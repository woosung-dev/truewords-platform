// /garden/past/[date] — 지난 훈독 하루 보기. 날짜 형식은 화면이 확인하고, 틀리면 요청하지 않고 "없는 날"을 보인다.
import { PastDayScreen } from "@/features/hoondok/meditate/components/past-screens";

type Props = { params: Promise<{ date: string }> };

export default async function HoondokPastDayPage({ params }: Props) {
  const { date } = await params;
  return <PastDayScreen date={date} />;
}
