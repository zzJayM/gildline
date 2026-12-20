export function routeId(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
