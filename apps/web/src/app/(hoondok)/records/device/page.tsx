// /records/device — 이 기기에 남은 기록 (C1 결정 9). 계정 저장 전 이 브라우저 localStorage 값만 보여 주므로 서버에서 읽을 것이 없다.
import { DeviceRecordsScreen } from "@/features/hoondok/records/components/device-records";

export default function HoondokDeviceRecordsPage() {
  return <DeviceRecordsScreen />;
}
