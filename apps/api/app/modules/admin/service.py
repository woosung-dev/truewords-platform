"""관리자 Service. 비즈니스 로직 담당, AsyncSession import 금지."""

import asyncio
import uuid

from fastapi import status

from app.core.errors import ConflictError, DomainError, NotFoundError
from app.modules.admin.auth import create_access_token, hash_password, verify_login_password
from app.modules.admin.models import AdminAuditLog, AdminRole, AdminUser
from app.modules.admin.repository import AdminRepository
from app.modules.admin.schemas import AdminLoginRequest, AdminLoginResponse, CreateAdminRequest


class AdminService:
    def __init__(self, repo: AdminRepository) -> None:
        self.repo = repo

    async def login(self, data: AdminLoginRequest) -> AdminLoginResponse:
        user = await self.repo.get_user_by_email(data.email)
        await self.repo.commit()  # bcrypt 차례를 기다리는 동안 커넥션을 쥐지 않는다
        # 없는 계정도 bcrypt 를 돌려 응답 시간으로 관리자 이메일이 드러나지 않게 한다.
        # bcrypt 는 CPU 를 오래 쓰므로 스레드에서 돌려 단일 워커 이벤트 루프를 막지 않는다.
        ok = await asyncio.to_thread(verify_login_password, data.password, user.hashed_password if user else None)
        if not user or not ok:
            raise DomainError(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="이메일 또는 비밀번호가 올바르지 않습니다",
            )
        if not user.is_active:
            raise DomainError(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="비활성화된 계정입니다",
            )
        token = create_access_token({"sub": str(user.id), "role": user.role, "email": user.email})
        return AdminLoginResponse(access_token=token)

    async def create_admin(self, data: CreateAdminRequest, *, commit: bool = True) -> AdminUser:
        existing = await self.repo.get_user_by_email(data.email)
        if existing:
            raise ConflictError(
                detail="이미 등록된 이메일입니다",
            )
        user = AdminUser(
            email=data.email,
            hashed_password=await asyncio.to_thread(hash_password, data.password),
            role=AdminRole(data.role),
        )
        saved = await self.repo.create_user(user)
        if commit:
            await self.repo.commit()
        return saved

    async def create_admin_with_audit(
        self, data: CreateAdminRequest, actor_id: uuid.UUID, ip_address: str | None = None
    ) -> AdminUser:
        """계정 생성과 감사 기록을 한 트랜잭션으로 확정한다. 감사 기록에 비밀번호는 넣지 않는다."""
        user = await self.create_admin(data, commit=False)
        await self.log_audit(
            admin_user_id=actor_id,
            action="admin_user.create",
            target_table="admin_users",
            target_id=user.id,
            changes={"email": user.email, "role": AdminRole(data.role).value},
            ip_address=ip_address,
        )
        return user

    async def set_admin_active(
        self, user_id: uuid.UUID, is_active: bool, actor_id: uuid.UUID, *, commit: bool = True
    ) -> tuple[AdminUser, bool]:
        """관리자 계정 활성/비활성 전환. ``(계정, 실제로 변경됐는지)`` 를 반환한다.

        계정을 삭제하지 않고 로그인만 막는다. ``login`` 이 ``is_active`` 를 검사해
        비활성 계정은 403 을 받는다.

        주의: ``get_current_admin`` 은 JWT 만 디코드하고 DB 를 다시 보지 않으므로,
        이미 발급된 쿠키는 만료(``ADMIN_JWT_EXPIRE_MINUTES``)까지 살아 있다.
        즉시 차단이 필요하면 그 지점에 DB 재확인을 추가해야 한다.

        자기 계정 비활성화는 금지한다 — 관리 API 게이트를 통과하는 계정이 스스로를
        잠그면 UI 로 되돌릴 수 없고 DB 직접 수정이 필요해진다.
        """
        if not is_active and user_id == actor_id:
            raise DomainError(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="본인 계정은 비활성화할 수 없습니다",
            )
        user = await self.repo.get_user_by_id(user_id)
        if user is None:
            raise NotFoundError(
                detail="계정을 찾을 수 없습니다",
            )
        # 멱등 — 중복 클릭이나 stale 화면에서 온 같은 값 요청이 감사 로그를 오염시키지 않도록.
        if user.is_active == is_active:
            return user, False
        await self.repo.set_user_active(user, is_active)
        if commit:
            await self.repo.commit()
        return user, True

    async def set_admin_active_with_audit(
        self,
        user_id: uuid.UUID,
        is_active: bool,
        actor_id: uuid.UUID,
        ip_address: str | None = None,
    ) -> AdminUser:
        """상태 전환과 감사 기록을 한 트랜잭션으로 확정한다.

        감사 기록이 실패하면 상태 변경도 취소된다. 값이 이미 같으면(멱등 재요청)
        아무것도 쓰지 않아 이력을 오염시키지 않는다.
        """
        user, changed = await self.set_admin_active(
            user_id=user_id, is_active=is_active, actor_id=actor_id, commit=False
        )
        if changed:
            await self.log_audit(
                admin_user_id=actor_id,
                action="admin_user.activate" if is_active else "admin_user.deactivate",
                target_table="admin_users",
                target_id=user.id,
                changes={"email": user.email, "is_active": is_active},
                ip_address=ip_address,
            )
        return user

    async def list_admins(self, limit: int = 100, offset: int = 0) -> list[AdminUser]:
        """관리자 계정 목록 조회 (읽기 전용)."""
        return await self.repo.list_users(limit=limit, offset=offset)

    async def get_audit_logs(self, limit: int = 50, offset: int = 0) -> list[AdminAuditLog]:
        """감사 로그 조회."""
        return await self.repo.get_audit_logs(limit=limit, offset=offset)

    async def log_audit(
        self,
        admin_user_id: uuid.UUID,
        action: str,
        target_table: str,
        target_id: uuid.UUID,
        changes: dict,
        ip_address: str | None = None,
        *,
        commit: bool = True,
    ) -> None:
        log = AdminAuditLog(
            admin_user_id=admin_user_id,
            action=action,
            target_table=target_table,
            target_id=target_id,
            changes=changes,
            ip_address=ip_address,
        )
        try:
            await self.repo.create_audit_log(log)
            if commit:
                await self.repo.commit()
        except Exception:
            await self.repo.rollback()
            raise
