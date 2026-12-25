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

public class NextClassWidgetProvider extends AppWidgetProvider {

    public static final String ACTION_REFRESH = "com.webschedule.app.ACTION_NEXT_WIDGET_REFRESH";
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
                ComponentName component = new ComponentName(context, NextClassWidgetProvider.class);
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
        Intent refreshIntent = new Intent(context, NextClassWidgetProvider.class);
        refreshIntent.setAction(ACTION_REFRESH);
        return PendingIntent.getBroadcast(
                context,
                2,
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
        RemoteViews loadingViews = new RemoteViews(context.getPackageName(), R.layout.widget_next_class);
        loadingViews.setOnClickPendingIntent(R.id.widget_next_root, WidgetDataFetcher.buildOpenAppIntent(context, 3));
        loadingViews.setOnClickPendingIntent(R.id.widget_next_refresh, buildRefreshIntent(context));
        loadingViews.setTextViewText(R.id.widget_next_course, "Đang cập nhật...");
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
        String badge = "Tiếp theo";
        String courseText = "Chưa có dữ liệu";
        String timeText = "";
        String metaText = "";
        String footer = "Chạm để mở app";

        if (result.status == WidgetDataFetcher.Status.UNAUTHENTICATED) {
            courseText = "Chưa đăng nhập";
            metaText = "Mở app để đồng bộ";
        } else if (result.status == WidgetDataFetcher.Status.NETWORK_ERROR) {
            courseText = "Mất kết nối";
            metaText = "Nhấn ↻ để thử lại";
        } else if (result.status == WidgetDataFetcher.Status.HTTP_ERROR || result.json == null) {
            courseText = "Lỗi tải lịch";
            metaText = "HTTP " + result.httpCode;
        } else {
            JSONObject json = result.json;
            String today = WidgetDataFetcher.extractIsoDatePart(json.optString("today", ""));
            JSONArray todaySessions = json.optJSONArray("todaySessions");
            JSONArray pendingAssignments = json.optJSONArray("pendingAssignments");
            int todayCount = todaySessions != null ? todaySessions.length() : 0;
            int pendingCount = pendingAssignments != null ? pendingAssignments.length() : 0;

            JSONObject nextSession = json.optJSONObject("nextSession");
            if (nextSession != null) {
                JSONObject course = nextSession.optJSONObject("course");
                courseText = course != null ? course.optString("name", "Buổi học") : "Buổi học";
                String start = nextSession.optString("startTime", "");
                String end = nextSession.optString("endTime", "");
                timeText = start + "–" + end;

                String room = WidgetDataFetcher.cleanRoom(nextSession.optString("room", ""));
                String nextDatePart = WidgetDataFetcher.extractIsoDatePart(nextSession.optString("date", ""));
                String nextDateShort = WidgetDataFetcher.formatIsoDateToVnShort(nextDatePart);

                StringBuilder meta = new StringBuilder();
                if (!nextDatePart.isEmpty() && nextDatePart.equals(today)) {
                    badge = "Hôm nay";
                } else if (!nextDateShort.isEmpty()) {
                    badge = "Ngày " + nextDateShort;
                }
                if (!room.isEmpty()) {
                    meta.append("Phòng ").append(room);
                } else if (!nextDateShort.isEmpty() && !nextDatePart.equals(today)) {
                    meta.append("Lịch ngày ").append(nextDateShort);
                } else {
                    meta.append("Chưa có phòng");
                }
                metaText = meta.toString();
            } else {
                courseText = "Trống lịch";
                timeText = "Không có buổi tới";
                metaText = "Nghỉ ngơi thôi!";
            }

            if (todayCount > 0 && pendingCount > 0) {
                footer = todayCount + " buổi · " + pendingCount + " bài tập";
            } else if (todayCount > 0) {
                footer = todayCount + " buổi hôm nay";
            } else if (pendingCount > 0) {
                footer = pendingCount + " bài tập sắp hạn";
            } else {
                footer = "WebSchedule";
            }
        }

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_next_class);
        views.setOnClickPendingIntent(R.id.widget_next_root, WidgetDataFetcher.buildOpenAppIntent(context, 3));
        views.setOnClickPendingIntent(R.id.widget_next_refresh, buildRefreshIntent(context));
        views.setTextViewText(R.id.widget_next_badge, badge);
        views.setTextViewText(R.id.widget_next_course, courseText);
        views.setTextViewText(R.id.widget_next_time, timeText);
        views.setTextViewText(R.id.widget_next_meta, metaText);
        views.setTextViewText(R.id.widget_next_footer, footer);
        return views;
    }
}
