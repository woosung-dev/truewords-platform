export function AdminDocumentTitle({ title }: { title?: string }) {
  return <title>{title ? `${title} | TrueWords 관리자` : "TrueWords 관리자"}</title>;
}
