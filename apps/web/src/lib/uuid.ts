const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 8-4-4-4-12 꼴 UUID 문자열인지(대소문자 무관). 버전 자리는 보지 않는다. */
export function isUuid(value: string): boolean {
  return UUID.test(value);
}
