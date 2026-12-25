export interface AndroidWidgetBridge {
  saveToken?: (token: string) => void;
  refresh?: () => void;
}

type AndroidWidgetWindow = Window & {
  AndroidWidget?: AndroidWidgetBridge;
};

export function buildWidgetApiUrl(originUrl: string, calendarToken: string): string {
  const origin = originUrl.trim().replace(/\/+$/, '');
  const token = calendarToken.trim();
  if (!origin || !token) return '';
  return `${origin}/api/widget?token=${encodeURIComponent(token)}`;
}

export function buildGoogleCalendarAddByUrlLink(): string {
  return 'https://calendar.google.com/calendar/u/0/r/settings/addbyurl';
}

export function buildKwgtFormula(originUrl: string, calendarToken: string): string {
  const apiUrl = buildWidgetApiUrl(originUrl, calendarToken);
  if (!apiUrl) return '';

  return [
    `$if(wg("${apiUrl}", json, .todaySessions[0].course.name) != "",`,
    `  "Hôm nay (" + wg("${apiUrl}", json, .todaySessions.length) + " buổi): " + wg("${apiUrl}", json, .todaySessions[0].startTime) + " " + wg("${apiUrl}", json, .todaySessions[0].course.name) + if(wg("${apiUrl}", json, .todaySessions[0].room) != "", " (" + wg("${apiUrl}", json, .todaySessions[0].room) + ")", ""),`,
    `  if(wg("${apiUrl}", json, .nextSession.course.name) != "",`,
    `    "Tiếp theo: " + wg("${apiUrl}", json, .nextSession.startTime) + " " + wg("${apiUrl}", json, .nextSession.course.name),`,
    `    "Không có lịch học hôm nay"))$`,
  ].join('\n');
}

export function hasAndroidWidgetBridge(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof (window as AndroidWidgetWindow).AndroidWidget?.saveToken === 'function';
}

export function syncAndroidWidgetBridge(calendarToken: string): boolean {
  if (typeof window === 'undefined' || !calendarToken.trim()) return false;
  const bridge = (window as AndroidWidgetWindow).AndroidWidget;
  if (typeof bridge?.saveToken !== 'function') return false;
  bridge.saveToken(calendarToken.trim());
  return true;
}
