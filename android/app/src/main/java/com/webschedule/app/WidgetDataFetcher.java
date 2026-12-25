package com.webschedule.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.webkit.CookieManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

public final class WidgetDataFetcher {

    public static final String BASE_URL = "https://webscheduleai.app";
    private static final String PREFS_NAME = "webschedule_widget";
    private static final String KEY_WIDGET_TOKEN = "widget_token";
    private static final Pattern TOKEN_PATTERN = Pattern.compile("^[a-fA-F0-9]{16,128}$");

    private WidgetDataFetcher() {}

    public enum Status {
        OK,
        UNAUTHENTICATED,
        NETWORK_ERROR,
        HTTP_ERROR
    }

    public static final class FetchResult {
        public final Status status;
        public final int httpCode;
        public final JSONObject json;
        public final String errorMessage;

        private FetchResult(Status status, int httpCode, JSONObject json, String errorMessage) {
            this.status = status;
            this.httpCode = httpCode;
            this.json = json;
            this.errorMessage = errorMessage;
        }

        public static FetchResult ok(JSONObject json) {
            return new FetchResult(Status.OK, 200, json, null);
        }

        public static FetchResult unauthenticated(String message) {
            return new FetchResult(Status.UNAUTHENTICATED, 401, null, message);
        }

        public static FetchResult networkError(String message) {
            return new FetchResult(Status.NETWORK_ERROR, 0, null, message);
        }

        public static FetchResult httpError(int code) {
            return new FetchResult(Status.HTTP_ERROR, code, null, "HTTP " + code);
        }
    }

    public static void saveToken(Context context, String token) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (token == null || token.trim().isEmpty()) {
            prefs.edit().remove(KEY_WIDGET_TOKEN).apply();
            return;
        }
        String trimmed = token.trim();
        if (!TOKEN_PATTERN.matcher(trimmed).matches()) {
            return;
        }
        prefs.edit().putString(KEY_WIDGET_TOKEN, trimmed).apply();
    }

    public static String getSavedToken(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String token = prefs.getString(KEY_WIDGET_TOKEN, "");
        return token != null ? token.trim() : "";
    }

    public static void refreshAllWidgets(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        triggerUpdateIfActive(context, manager, ScheduleWidgetProvider.class, ScheduleWidgetProvider.ACTION_REFRESH);
        triggerUpdateIfActive(context, manager, NextClassWidgetProvider.class, NextClassWidgetProvider.ACTION_REFRESH);
    }

    private static void triggerUpdateIfActive(
            Context context,
            AppWidgetManager manager,
            Class<?> providerClass,
            String refreshAction
    ) {
        ComponentName component = new ComponentName(context, providerClass);
        int[] ids = manager.getAppWidgetIds(component);
        if (ids != null && ids.length > 0) {
            Intent intent = new Intent(context, providerClass);
            intent.setAction(refreshAction);
            intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
            context.sendBroadcast(intent);
        }
    }

    public static FetchResult fetch(Context context) {
        String token = getSavedToken(context);
        String cookies = readCookiesSafely();

        if (!token.isEmpty()) {
            try {
                String encodedToken = URLEncoder.encode(token, "UTF-8");
                FetchResult tokenResult = performRequest(BASE_URL + "/api/widget?token=" + encodedToken, null);
                if (tokenResult.status != Status.UNAUTHENTICATED) {
                    return tokenResult;
                }
                if (cookies.isEmpty()) {
                    return tokenResult;
                }
            } catch (Exception e) {
                if (cookies.isEmpty()) {
                    return FetchResult.networkError(e.getMessage());
                }
            }
        }

        if (cookies.isEmpty()) {
            return FetchResult.unauthenticated("Chưa đăng nhập");
        }

        return performRequest(BASE_URL + "/api/widget", cookies);
    }

    private static String readCookiesSafely() {
        try {
            String cookies = CookieManager.getInstance().getCookie(BASE_URL);
            return cookies != null ? cookies.trim() : "";
        } catch (Exception ignored) {
            return "";
        }
    }

    private static FetchResult performRequest(String urlString, String cookieHeader) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlString);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            conn.setRequestProperty("Accept", "application/json");
            if (cookieHeader != null && !cookieHeader.isEmpty()) {
                conn.setRequestProperty("Cookie", cookieHeader);
            }

            int status = conn.getResponseCode();
            if (status == 401) {
                return FetchResult.unauthenticated("Phiên đăng nhập đã hết hạn");
            }
            if (status < 200 || status >= 300) {
                return FetchResult.httpError(status);
            }

            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
            }
            return FetchResult.ok(new JSONObject(sb.toString()));
        } catch (Exception e) {
            return FetchResult.networkError(e.getMessage());
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    public static String extractIsoDatePart(String rawDate) {
        if (rawDate == null || rawDate.length() < 10) {
            return "";
        }
        return rawDate.substring(0, 10);
    }

    public static String formatIsoDateToVnFull(String isoDate) {
        String datePart = extractIsoDatePart(isoDate);
        if (datePart.length() != 10 || datePart.charAt(4) != '-' || datePart.charAt(7) != '-') {
            return "";
        }
        return datePart.substring(8, 10) + "/" + datePart.substring(5, 7) + "/" + datePart.substring(0, 4);
    }

    public static String formatIsoDateToVnShort(String isoDate) {
        String datePart = extractIsoDatePart(isoDate);
        if (datePart.length() != 10 || datePart.charAt(4) != '-' || datePart.charAt(7) != '-') {
            return "";
        }
        return datePart.substring(8, 10) + "/" + datePart.substring(5, 7);
    }

    public static String buildFooterSummary(JSONObject json) {
        if (json == null) {
            return "Chạm để mở WebSchedule";
        }
        JSONArray assignments = json.optJSONArray("pendingAssignments");
        JSONArray exams = json.optJSONArray("upcomingExams");
        int pendingCount = assignments != null ? assignments.length() : 0;
        int examCount = exams != null ? exams.length() : 0;

        if (pendingCount > 0 && examCount > 0) {
            return pendingCount + " bài tập · " + examCount + " lịch thi";
        }
        if (pendingCount > 0) {
            return pendingCount + " bài tập sắp hạn";
        }
        if (examCount > 0) {
            return examCount + " lịch thi sắp tới";
        }
        return "Chạm để mở WebSchedule";
    }

    public static String cleanRoom(String room) {
        if (room == null) {
            return "";
        }
        String trimmed = room.trim();
        if (trimmed.isEmpty() || "null".equalsIgnoreCase(trimmed)) {
            return "";
        }
        return trimmed;
    }

    public static PendingIntent buildOpenAppIntent(Context context, int requestCode) {
        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
                context,
                requestCode,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}
