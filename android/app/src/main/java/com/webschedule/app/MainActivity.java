package com.webschedule.app;

import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.addJavascriptInterface(new AndroidWidgetBridge(webView), "AndroidWidget");
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        try {
            CookieManager.getInstance().flush();
        } catch (Exception ignored) {
            // ignore cookie flush failures
        }
        WidgetDataFetcher.refreshAllWidgets(getApplicationContext());
    }

    private final class AndroidWidgetBridge {
        private final WebView webView;

        AndroidWidgetBridge(WebView webView) {
            this.webView = webView;
        }

        private boolean isTrustedOrigin() {
            String currentUrl = webView.getUrl();
            return currentUrl != null
                    && (currentUrl.equals(WidgetDataFetcher.BASE_URL)
                    || currentUrl.startsWith(WidgetDataFetcher.BASE_URL + "/"));
        }

        @JavascriptInterface
        public void saveToken(String token) {
            webView.post(() -> {
                if (!isTrustedOrigin()) {
                    return;
                }
                WidgetDataFetcher.saveToken(getApplicationContext(), token);
                WidgetDataFetcher.refreshAllWidgets(getApplicationContext());
            });
        }

        @JavascriptInterface
        public void refresh() {
            webView.post(() -> {
                if (!isTrustedOrigin()) {
                    return;
                }
                WidgetDataFetcher.refreshAllWidgets(getApplicationContext());
            });
        }
    }
}
