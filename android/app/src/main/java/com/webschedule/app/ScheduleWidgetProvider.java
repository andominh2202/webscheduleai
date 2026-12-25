package com.webschedule.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class ScheduleWidgetProvider extends AppWidgetProvider {

    public static final String ACTION_REFRESH = "com.webschedule.app.ACTION_WIDGET_REFRESH";
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        if (appWidgetIds == null || appWidgetIds.length == 0) {
            return;
        }
        PendingResult pendingResult = goAsync();
        final Context appContext = context.getApplicationContext();
        final int[] targetIds = appWidgetIds.clone();
        refreshWidgetsAsync(appContext, appWidgetManager, targetIds, pendingResult);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent != null && ACTION_REFRESH.equals(intent.getAction())) {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            int[] ids = intent.getIntArrayExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS);
            if (ids == null || ids.length == 0) {
                ComponentName component = new ComponentName(context, ScheduleWidgetProvider.class);
                ids = manager.getAppWidgetIds(component);
            }
            if (ids == null || ids.length == 0) {
                return;
            }
            PendingResult pendingResult = goAsync();
            final Context appContext = context.getApplicationContext();
            final int[] targetIds = ids.clone();
            refreshWidgetsAsync(appContext, manager, targetIds, pendingResult);
        }
    }

    private static PendingIntent buildRefreshIntent(Context context) {
        Intent refreshIntent = new Intent(context, ScheduleWidgetProvider.class);
        refreshIntent.setAction(ACTION_REFRESH);
        return PendingIntent.getBroadcast(
                context,
                1,
                refreshIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static void refreshWidgetsAsync(
            Context context,
            AppWidgetManager manager,
            int[] appWidgetIds,
            PendingResult pendingResult
    ) {
        RemoteViews loadingViews = new RemoteViews(context.getPackageName(), R.layout.widget_schedule);
        loadingViews.setOnClickPendingIntent(R.id.widget_root, WidgetDataFetcher.buildOpenAppIntent(context, 0));
        loadingViews.setOnClickPendingIntent(R.id.widget_refresh, buildRefreshIntent(context));
        loadingViews.setTextViewText(R.id.widget_body, "Đang cập nhật lịch học...");
        for (int appWidgetId : appWidgetIds) {
            manager.updateAppWidget(appWidgetId, loadingViews);
        }

        EXECUTOR.execute(() -> {
            try {
                WidgetDataFetcher.FetchResult result = WidgetDataFetcher.fetch(context);
                RemoteViews views = buildViews(context, result);
                for (int appWidgetId : appWidgetIds) {
                    manager.updateAppWidget(appWidgetId, views);
                }
            } finally {
                if (pendingResult != null) {
                    pendingResult.finish();
                }
            }
        });
    }

    private static RemoteViews buildViews(Context context, WidgetDataFetcher.FetchResult result) {
        String subtitle = "Lịch học hôm nay";
        String body;
        String footer = "Chạm để mở WebSchedule";

        if (result.status == WidgetDataFetcher.Status.UNAUTHENTICATED) {
            if (result.httpCode == 401 && result.errorMessage != null && result.errorMessage.contains("hết hạn")) {
                body = "Phiên đăng nhập đã hết hạn.\nChạm để mở WebSchedule và đăng nhập lại.";
            } else {
                body = "Chưa đăng nhập.\nMở ứng dụng WebSchedule để đăng nhập và đồng bộ lịch học.";
            }
        } else if (result.status == WidgetDataFetcher.Status.NETWORK_ERROR) {
            body = "Không có kết nối mạng.\nNhấn Làm mới khi có mạng.";
        } else if (result.status == WidgetDataFetcher.Status.HTTP_ERROR || result.json == null) {
            body = "Không thể tải lịch (HTTP " + result.httpCode + ").\nNhấn Làm mới để thử lại.";
        } else {
            JSONObject json = result.json;
            String today = WidgetDataFetcher.extractIsoDatePart(json.optString("today", ""));
            String todayVn = WidgetDataFetcher.formatIsoDateToVnFull(today);
            JSONArray todaySessions = json.optJSONArray("todaySessions");
            int todayCount = todaySessions != null ? todaySessions.length() : 0;

            if (!todayVn.isEmpty()) {
                subtitle = "Hôm nay · " + todayVn + (todayCount > 0 ? " · " + todayCount + " buổi" : "");
            }

            if (todaySessions != null && todaySessions.length() > 0) {
                StringBuilder lines = new StringBuilder();
                int max = Math.min(todaySessions.length(), 4);
                for (int i = 0; i < max; i++) {
                    JSONObject s = todaySessions.optJSONObject(i);
                    if (s == null) continue;
                    String start = s.optString("startTime", "");
                    String end = s.optString("endTime", "");
                    String room = WidgetDataFetcher.cleanRoom(s.optString("room", ""));
                    JSONObject course = s.optJSONObject("course");
                    String courseName = course != null ? course.optString("name", "Buổi học") : "Buổi học";

                    if (lines.length() > 0) {
                        lines.append("\n");
                    }
                    lines.append("• ").append(start).append("–").append(end).append("  ").append(courseName);
                    if (!room.isEmpty()) {
                        lines.append(" (P.").append(room).append(")");
                    }
                }
                if (todaySessions.length() > max) {
                    lines.append("\n+ ").append(todaySessions.length() - max).append(" buổi khác...");
                }
                body = lines.toString();
            } else {
                JSONObject nextSession = json.optJSONObject("nextSession");
                if (nextSession != null) {
                    JSONObject course = nextSession.optJSONObject("course");
                    String courseName = course != null ? course.optString("name", "Buổi học") : "Buổi học";
                    String start = nextSession.optString("startTime", "");
                    String end = nextSession.optString("endTime", "");
                    String room = WidgetDataFetcher.cleanRoom(nextSession.optString("room", ""));
                    String nextDatePart = WidgetDataFetcher.extractIsoDatePart(nextSession.optString("date", ""));
                    String nextDateShort = WidgetDataFetcher.formatIsoDateToVnShort(nextDatePart);

                    StringBuilder nextLine = new StringBuilder("Hôm nay trống lịch học.\nTiếp theo");
                    if (!nextDateShort.isEmpty() && !nextDatePart.equals(today)) {
                        nextLine.append(" (").append(nextDateShort).append(")");
                    }
                    nextLine.append(": ").append(courseName).append(" · ").append(start).append("–").append(end);
                    if (!room.isEmpty()) {
                        nextLine.append(" (P.").append(room).append(")");
                    }
                    body = nextLine.toString();
                } else {
                    body = "Hôm nay bạn không có lịch học nào.";
                }
            }

            footer = WidgetDataFetcher.buildFooterSummary(json);
        }

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_schedule);
        views.setOnClickPendingIntent(R.id.widget_root, WidgetDataFetcher.buildOpenAppIntent(context, 0));
        views.setOnClickPendingIntent(R.id.widget_refresh, buildRefreshIntent(context));
        views.setTextViewText(R.id.widget_subtitle, subtitle);
        views.setTextViewText(R.id.widget_body, body);
        views.setTextViewText(R.id.widget_footer, footer);
        return views;
    }
}
