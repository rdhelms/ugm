// Pages of the web inside an app: the text of a page, with its headings, colours and links. Neither its style sheets nor its scripts are used,
// and the phone has no network: a page comes from the app itself.
package android.webkit;

import android.content.*;
import android.graphics.*;
import android.os.*;
import android.text.*;
import android.text.style.*;
import android.view.*;
import java.io.*;
import java.util.*;

final class WebViewFactory$Native {
  private static final Pages ONE = new Pages();
  static WebViewFactoryProvider getProvider() { return ONE; }
}
final class Pages extends WebViewFactoryProvider$Rest {
  private final WebViewFactoryProvider$Statics statics = new Agent();
  private final CookieManager cookies = new Cookies();
  public WebViewFactoryProvider$Statics getStatics() { return statics; }
  public WebViewProvider createWebView(WebView v, WebView$PrivateAccess p) { return new Page(v, p); }
  public CookieManager getCookieManager() { return cookies; }
}
final class Cookies extends CookieManager { // the last of each name that was set for a page's host
  private final HashMap all = new HashMap();
  private boolean takes = true, files;
  private static String host(String u) { String h = android.net.Uri.parse(u.indexOf("://") < 0 ? "http://" + u : u).getHost(); return h == null ? "" : h; }
  public synchronized void setAcceptCookie(boolean v) { takes = v; }
  public synchronized boolean acceptCookie() { return takes; }
  public synchronized void setCookie(String u, String v) {
    TreeMap m = (TreeMap) all.get(host(u));
    if (m == null) all.put(host(u), m = new TreeMap());
    String s = v.split(";")[0].trim();
    int at = s.indexOf('=');
    m.put(at < 0 ? "" : s.substring(0, at).trim(), s);
  }
  public synchronized String getCookie(String u) { TreeMap m = (TreeMap) all.get(host(u)); return m == null || m.isEmpty() ? null : TextUtils.join("; ", m.values()); }
  public String getCookie(String u, boolean hidden) { return getCookie(u); }
  public synchronized String getCookie(android.net.WebAddress a) { return getCookie(a.toString()); }
  public void removeSessionCookie() {}
  public synchronized void removeAllCookie() { all.clear(); }
  public synchronized boolean hasCookies() { return !all.isEmpty(); }
  public synchronized boolean hasCookies(boolean hidden) { return !all.isEmpty(); }
  public void removeExpiredCookie() {}
  protected void flushCookieStore() {}
  protected boolean allowFileSchemeCookiesImpl() { return files; }
  protected void setAcceptFileSchemeCookiesImpl(boolean v) { files = v; }
}
// What an app wishes of its pages; it is kept, and changes nothing.
final class Wishes extends WebSettings {
  private boolean navDump, supportZoom, mediaPlaybackRequiresUserGesture, builtInZoomControls, displayZoomControls, allowFileAccess = true, allowContentAccess, loadWithOverviewMode, enableSmoothTransition, useWebViewBackgroundForOverscrollBackground, saveFormData, savePassword, lightTouchEnabled, useDoubleTree, useWideViewPort, supportMultipleWindows, loadsImagesAutomatically = true, blockNetworkImage, blockNetworkLoads, javaScriptEnabled, allowUniversalAccessFromFileURLs, allowFileAccessFromFileURLs, pluginsEnabled, appCacheEnabled, databaseEnabled, domStorageEnabled, geolocationEnabled, javaScriptCanOpenWindowsAutomatically, needInitialFocus;
  private int textZoom = 100, userAgent, minimumFontSize = 8, minimumLogicalFontSize = 8, defaultFontSize = 16, defaultFixedFontSize = 13, cacheMode = -1;
  private WebSettings$TextSize textSize;
  private WebSettings$ZoomDensity defaultZoom;
  private WebSettings$LayoutAlgorithm layoutAlgorithm;
  private String standardFontFamily = "sans-serif", fixedFontFamily, sansSerifFontFamily, serifFontFamily, cursiveFontFamily, fantasyFontFamily, pluginsPath, databasePath, geolocationDatabasePath, appCachePath, defaultTextEncodingName = "UTF-8", userAgentString = WebSettings.getDefaultUserAgent(null);
  private WebSettings$PluginState pluginState;
  private long appCacheMaxSize;
  private WebSettings$RenderPriority renderPriority;
  public void setNavDump(boolean v) { navDump = v; } public void setSupportZoom(boolean v) { supportZoom = v; }
  public void setMediaPlaybackRequiresUserGesture(boolean v) { mediaPlaybackRequiresUserGesture = v; } public void setBuiltInZoomControls(boolean v) { builtInZoomControls = v; }
  public void setDisplayZoomControls(boolean v) { displayZoomControls = v; } public void setAllowFileAccess(boolean v) { allowFileAccess = v; }
  public void setAllowContentAccess(boolean v) { allowContentAccess = v; } public void setLoadWithOverviewMode(boolean v) { loadWithOverviewMode = v; }
  public void setEnableSmoothTransition(boolean v) { enableSmoothTransition = v; } public void setUseWebViewBackgroundForOverscrollBackground(boolean v) { useWebViewBackgroundForOverscrollBackground = v; }
  public void setSaveFormData(boolean v) { saveFormData = v; } public void setSavePassword(boolean v) { savePassword = v; } public void setTextZoom(int v) { textZoom = v; }
  public void setTextSize(WebSettings$TextSize v) { textSize = v; } public void setDefaultZoom(WebSettings$ZoomDensity v) { defaultZoom = v; }
  public void setLightTouchEnabled(boolean v) { lightTouchEnabled = v; } public void setUseDoubleTree(boolean v) { useDoubleTree = v; } public void setUserAgent(int v) { userAgent = v; }
  public void setUseWideViewPort(boolean v) { useWideViewPort = v; } public void setSupportMultipleWindows(boolean v) { supportMultipleWindows = v; }
  public void setLayoutAlgorithm(WebSettings$LayoutAlgorithm v) { layoutAlgorithm = v; } public void setStandardFontFamily(String v) { standardFontFamily = v; }
  public void setFixedFontFamily(String v) { fixedFontFamily = v; } public void setSansSerifFontFamily(String v) { sansSerifFontFamily = v; } public void setSerifFontFamily(String v) { serifFontFamily = v; }
  public void setCursiveFontFamily(String v) { cursiveFontFamily = v; } public void setFantasyFontFamily(String v) { fantasyFontFamily = v; } public void setMinimumFontSize(int v) { minimumFontSize = v; }
  public void setMinimumLogicalFontSize(int v) { minimumLogicalFontSize = v; } public void setDefaultFontSize(int v) { defaultFontSize = v; }
  public void setDefaultFixedFontSize(int v) { defaultFixedFontSize = v; } public void setLoadsImagesAutomatically(boolean v) { loadsImagesAutomatically = v; }
  public void setBlockNetworkImage(boolean v) { blockNetworkImage = v; } public void setBlockNetworkLoads(boolean v) { blockNetworkLoads = v; }
  public void setJavaScriptEnabled(boolean v) { javaScriptEnabled = v; } public void setAllowUniversalAccessFromFileURLs(boolean v) { allowUniversalAccessFromFileURLs = v; }
  public void setAllowFileAccessFromFileURLs(boolean v) { allowFileAccessFromFileURLs = v; } public void setPluginsEnabled(boolean v) { pluginsEnabled = v; }
  public void setPluginState(WebSettings$PluginState v) { pluginState = v; } public void setPluginsPath(String v) { pluginsPath = v; } public void setDatabasePath(String v) { databasePath = v; }
  public void setGeolocationDatabasePath(String v) { geolocationDatabasePath = v; } public void setAppCacheEnabled(boolean v) { appCacheEnabled = v; } public void setAppCachePath(String v) { appCachePath = v; }
  public void setAppCacheMaxSize(long v) { appCacheMaxSize = v; } public void setDatabaseEnabled(boolean v) { databaseEnabled = v; } public void setDomStorageEnabled(boolean v) { domStorageEnabled = v; }
  public void setGeolocationEnabled(boolean v) { geolocationEnabled = v; } public void setJavaScriptCanOpenWindowsAutomatically(boolean v) { javaScriptCanOpenWindowsAutomatically = v; }
  public void setDefaultTextEncodingName(String v) { defaultTextEncodingName = v; } public void setUserAgentString(String v) { userAgentString = v; }
  public void setNeedInitialFocus(boolean v) { needInitialFocus = v; } public void setRenderPriority(WebSettings$RenderPriority v) { renderPriority = v; } public void setCacheMode(int v) { cacheMode = v; }
  public boolean getNavDump() { return navDump; } public boolean supportZoom() { return supportZoom; } public boolean getMediaPlaybackRequiresUserGesture() { return mediaPlaybackRequiresUserGesture; }
  public boolean getBuiltInZoomControls() { return builtInZoomControls; } public boolean getDisplayZoomControls() { return displayZoomControls; } public boolean getAllowFileAccess() { return allowFileAccess; }
  public boolean getAllowContentAccess() { return allowContentAccess; } public boolean getLoadWithOverviewMode() { return loadWithOverviewMode; }
  public boolean enableSmoothTransition() { return enableSmoothTransition; } public boolean getUseWebViewBackgroundForOverscrollBackground() { return useWebViewBackgroundForOverscrollBackground; }
  public boolean getSaveFormData() { return saveFormData; } public boolean getSavePassword() { return savePassword; } public int getTextZoom() { return textZoom; }
  public WebSettings$TextSize getTextSize() { return textSize; } public WebSettings$ZoomDensity getDefaultZoom() { return defaultZoom; } public boolean getLightTouchEnabled() { return lightTouchEnabled; }
  public boolean getUseDoubleTree() { return useDoubleTree; } public int getUserAgent() { return userAgent; } public boolean getUseWideViewPort() { return useWideViewPort; }
  public boolean supportMultipleWindows() { return supportMultipleWindows; } public WebSettings$LayoutAlgorithm getLayoutAlgorithm() { return layoutAlgorithm; }
  public String getStandardFontFamily() { return standardFontFamily; } public String getFixedFontFamily() { return fixedFontFamily; } public String getSansSerifFontFamily() { return sansSerifFontFamily; }
  public String getSerifFontFamily() { return serifFontFamily; } public String getCursiveFontFamily() { return cursiveFontFamily; } public String getFantasyFontFamily() { return fantasyFontFamily; }
  public int getMinimumFontSize() { return minimumFontSize; } public int getMinimumLogicalFontSize() { return minimumLogicalFontSize; } public int getDefaultFontSize() { return defaultFontSize; }
  public int getDefaultFixedFontSize() { return defaultFixedFontSize; } public boolean getLoadsImagesAutomatically() { return loadsImagesAutomatically; }
  public boolean getBlockNetworkImage() { return blockNetworkImage; } public boolean getBlockNetworkLoads() { return blockNetworkLoads; } public boolean getDomStorageEnabled() { return domStorageEnabled; }
  public String getDatabasePath() { return databasePath; } public boolean getDatabaseEnabled() { return databaseEnabled; } public boolean getJavaScriptEnabled() { return javaScriptEnabled; }
  public boolean getAllowUniversalAccessFromFileURLs() { return allowUniversalAccessFromFileURLs; } public boolean getAllowFileAccessFromFileURLs() { return allowFileAccessFromFileURLs; }
  public boolean getPluginsEnabled() { return pluginsEnabled; } public WebSettings$PluginState getPluginState() { return pluginState; } public String getPluginsPath() { return pluginsPath; }
  public boolean getJavaScriptCanOpenWindowsAutomatically() { return javaScriptCanOpenWindowsAutomatically; } public String getDefaultTextEncodingName() { return defaultTextEncodingName; }
  public String getUserAgentString() { return userAgentString; } public int getCacheMode() { return cacheMode; }
}
final class Agent extends WebViewFactoryProvider$Statics$Rest {
  public String getDefaultUserAgent(Context c) { return "Mozilla/5.0 (Linux; Android 4.4; UGM) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Mobile Safari/537.36"; }
}
final class Page extends WebViewProvider$Rest implements Runnable {
  final WebView view; final WebView$PrivateAccess way; private final WebSettings settings = new Wishes();
  WebViewClient client = new WebViewClient(); private WebChromeClient chrome;
  private final ArrayList before = new ArrayList(); private String url, html = "", title; Spanned text = new SpannedString(""); StaticLayout lines; int paper = -1; final TextPaint paint = new TextPaint(1);
  private final PageView shown = new PageView(this); private final PageScroll scroll = new PageScroll(this);
  Page(WebView v, WebView$PrivateAccess p) { view = v; way = p; paint.setTextSize(16 * v.getResources().getDisplayMetrics().density); paint.density = v.getResources().getDisplayMetrics().density; paint.setColor(-16777216); paint.linkColor = 0xff0000ee; }
  public void init(Map interfaces, boolean secret) { view.setWillNotDraw(false); view.setFocusable(true); view.setFocusableInTouchMode(true); view.setVerticalScrollBarEnabled(true); }
  public WebViewProvider$ViewDelegate getViewDelegate() { return shown; }
  public WebViewProvider$ScrollDelegate getScrollDelegate() { return scroll; }
  public WebSettings getSettings() { return settings; }
  public void setWebViewClient(WebViewClient c) { client = c == null ? new WebViewClient() : c; }
  public void setWebChromeClient(WebChromeClient c) { chrome = c; }
  public String getUrl() { return url; }
  public String getOriginalUrl() { return url; }
  public String getTitle() { return title; }
  public int getProgress() { return 100; }
  public float getScale() { return paint.density; }
  public int getContentHeight() { return lines == null ? 0 : (int) (lines.getHeight() / paint.density); }
  public boolean canGoBack() { return before.size() > 1; }
  public void goBack() { if (before.size() < 2) return; before.remove(before.size() - 1); String s = (String) before.remove(before.size() - 1); loadUrl(s); }
  public void reload() { if (before.size() > 0) loadUrl((String) before.remove(before.size() - 1)); }
  public boolean pageUp(boolean top) { view.scrollTo(0, top ? 0 : Math.max(0, view.getScrollY() - view.getHeight())); return true; }
  public boolean pageDown(boolean end) { view.scrollTo(0, end ? most() : Math.min(most(), view.getScrollY() + view.getHeight())); return true; }
  public void loadUrl(String u, Map headers) { loadUrl(u); }
  public void loadUrl(String u) {
    if (u == null || u.startsWith("javascript:")) return;
    String part = u.indexOf('#') < 0 ? u : u.substring(0, u.indexOf('#'));
    byte[] b = null;
    try {
      if (part.startsWith("data:")) { int c = part.indexOf(','); b = java.net.URLDecoder.decode(part.substring(c + 1).replace("+", "%2B"), "UTF-8").getBytes("UTF-8"); if (part.substring(0, c).endsWith("base64")) b = android.util.Base64.decode(b, 0); }
      else if (part.startsWith("file:///android_asset/")) b = all(view.getContext().getAssets().open(Uri(part.substring(22))));
      else if (part.startsWith("file:///android_res/")) { String s = part.substring(20); int dot = s.lastIndexOf('.'); b = all(view.getResources().openRawResource(view.getResources().getIdentifier(dot < 0 ? s : s.substring(0, dot), null, view.getContext().getPackageName()))); }
      else if (part.startsWith("file:")) b = all(new FileInputStream(Uri(part.substring(part.startsWith("file://") ? 7 : 5))));
      else if (part.equals("about:blank")) b = new byte[0];
    } catch (Exception e) {}
    if (b == null) { client.onReceivedError(view, -2, "net::ERR_NAME_NOT_RESOLVED", u); b = ("This phone has no network: " + u).getBytes(); }
    show(u, words(b), part.endsWith(".txt"));
  }
  private static String Uri(String s) { return android.net.Uri.decode(s); }
  private static String words(byte[] b) { try { String s = new String(b, "UTF-8"); String low = s.length() > 2000 ? s.substring(0, 2000).toLowerCase() : s.toLowerCase(); return low.indexOf("charset=iso-8859-1") >= 0 || low.indexOf("charset=windows-1252") >= 0 ? new String(b, "ISO-8859-1") : s; } catch (UnsupportedEncodingException e) { return new String(b); } }
  private static byte[] all(InputStream in) throws IOException { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[8192]; for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n); in.close(); return o.toByteArray(); }
  public void loadData(String s, String kind, String code) { if ("base64".equals(code)) s = words(android.util.Base64.decode(s, 0)); else if (s.indexOf('%') >= 0) try { s = java.net.URLDecoder.decode(s.replace("+", "%2B"), "UTF-8"); } catch (Exception e) {} show("data:" + kind, s, "text/plain".equals(kind)); }
  public void loadDataWithBaseURL(String base, String s, String kind, String code, String past) { show(base == null ? "about:blank" : base, s, "text/plain".equals(kind)); }
  private void show(String u, String s, boolean plain) {
    url = u;
    before.add(u);
    int a = s.indexOf("<title>"), b = s.indexOf("</title>");
    title = a >= 0 && b > a ? s.substring(a + 7, b) : u;
    int body = plain ? -1 : s.toLowerCase().indexOf("<body");
    String h = body < 0 ? s : s.substring(body);
    if (!plain) h = h.replaceAll("(?is)<(style|script|title)[^>]*>.*?</\\1>", "").replaceAll("(?i)<li[^>]*>", "<br>\u2022 ").replaceAll("(?i)</(ul|ol|table)>", "<br>").replaceAll("(?i)<(tr|hr)[^>]*>", "<br>").replaceAll("(?i)</?t[dh][^>]*>", " ");
    text = plain ? (Spanned) new SpannedString(s) : Html.fromHtml(h);
    int end = text.length();
    while (end > 0 && text.charAt(end - 1) <= ' ') end--;
    text = (Spanned) text.subSequence(0, end);
    if (!plain && s.toLowerCase().indexOf("bgcolor=\"#000") > 0) { paper = -16777216; paint.setColor(-1); }
    lines = null;
    view.scrollTo(0, 0);
    view.requestLayout();
    view.invalidate();
    client.onPageStarted(view, u, null);
    if (view.getHandler() != null) view.post(this); else new Handler().post(this);
  }
  public void run() { if (chrome != null) { chrome.onProgressChanged(view, 100); chrome.onReceivedTitle(view, title); } client.onPageFinished(view, url); }
  int room() { return (int) (8 * paint.density); }
  void lay(int wide) { if (lines == null || lines.getWidth() != Math.max(1, wide - 2 * room())) lines = new StaticLayout(text, paint, Math.max(1, wide - 2 * room()), Layout$Alignment.ALIGN_NORMAL, 1.15f, 0, true); }
  int high() { return lines == null ? 0 : lines.getHeight() + 2 * room(); }
  int most() { return Math.max(0, high() - view.getHeight()); }
}
final class PageScroll extends WebViewProvider$ScrollDelegate$Rest {
  private final Page p;
  PageScroll(Page p) { this.p = p; }
  public int computeHorizontalScrollRange() { return p.view.getWidth(); }
  public int computeVerticalScrollRange() { return p.high(); }
  public int computeVerticalScrollOffset() { return p.view.getScrollY(); }
  public void computeScroll() {}
  public int computeVerticalScrollExtent() { return p.view.getHeight(); }
}
final class PageView extends WebViewProvider$ViewDelegate$Rest {
  private final Page p; private float y, from; private boolean moved;
  PageView(Page p) { this.p = p; }
  public void onDraw(Canvas c) {
    int wide = p.view.getWidth();
    c.save();
    if (p.paper != 0) { c.clipRect(0, p.view.getScrollY(), wide, p.view.getScrollY() + p.view.getHeight()); c.drawColor(p.paper); }
    p.lay(wide);
    c.translate(p.room(), p.room());
    p.lines.draw(c);
    c.restore();
  }
  public void onDrawVerticalScrollBar(Canvas c, android.graphics.drawable.Drawable d, int l, int t, int r, int b) { d.setBounds(l, t, r, b); d.draw(c); }
  public void setBackgroundColor(int v) { p.paper = v; if ((v >>> 24) > 128 && ((v >> 16 & 255) * 3 + (v >> 8 & 255) * 6 + (v & 255)) < 900) p.paint.setColor(-1); p.view.invalidate(); }
  public void setLayoutParams(ViewGroup$LayoutParams l) { p.way.super_setLayoutParams(l); }
  public void setOverScrollMode(int v) {}
  public void setScrollBarStyle(int v) {}
  public void setLayerType(int v, Paint a) {}
  public void onVisibilityChanged(View v, int a) {}
  public void onAttachedToWindow() {}
  public void onDetachedFromWindow() {}
  public void onWindowVisibilityChanged(int v) {}
  public void onSizeChanged(int a, int b, int c, int d) {}
  public void onScrollChanged(int a, int b, int c, int d) {}
  public void onFocusChanged(boolean v, int a, Rect b) {}
  public void onWindowFocusChanged(boolean v) {}
  public void onConfigurationChanged(android.content.res.Configuration c) {}
  public void preDispatchDraw(Canvas c) {}
  public android.view.inputmethod.InputConnection onCreateInputConnection(android.view.inputmethod.EditorInfo e) { return null; }
  public boolean setFrame(int l, int t, int r, int b) { return p.way.super_setFrame(l, t, r, b); }
  public boolean dispatchKeyEvent(KeyEvent e) { return p.way.super_dispatchKeyEvent(e); }
  public boolean requestFocus(int way, Rect r) { return p.way.super_requestFocus(way, r); }
  public void onMeasure(int w, int h) {
    int wide = View$MeasureSpec.getSize(w), high = View$MeasureSpec.getSize(h), kind = View$MeasureSpec.getMode(h);
    if (View$MeasureSpec.getMode(w) == 0) wide = p.view.getResources().getDisplayMetrics().widthPixels;
    if (kind != 0x40000000) { p.lay(wide); high = kind == 0 ? p.high() : Math.min(high, p.high()); }
    p.way.setMeasuredDimension(wide, high);
  }
  public boolean onKeyDown(int k, KeyEvent e) { if (k == 19 || k == 20) { p.view.scrollTo(0, Math.max(0, Math.min(p.most(), p.view.getScrollY() + (k == 19 ? -60 : 60)))); return true; } return false; }
  public boolean onTouchEvent(MotionEvent e) {
    switch (e.getActionMasked()) {
      case 0: y = from = e.getY(); moved = false; return true;
      case 2:
        if (Math.abs(e.getY() - from) > p.room()) moved = true;
        if (moved) p.view.scrollTo(0, Math.max(0, Math.min(p.most(), p.view.getScrollY() + (int) (y - e.getY()))));
        y = e.getY();
        return true;
      case 1:
        if (!moved && p.lines != null) {
          int line = p.lines.getLineForVertical((int) e.getY() + p.view.getScrollY() - p.room()), at = p.lines.getOffsetForHorizontal(line, e.getX() - p.room());
          URLSpan[] links = (URLSpan[]) p.text.getSpans(at, at, URLSpan.class);
          if (links.length > 0) go(links[0].getURL());
          p.view.performClick();
        }
    }
    return true;
  }
  private void go(String u) {
    if (u.indexOf(':') < 0 && p.getUrl() != null && p.getUrl().indexOf('/') > 0) u = p.getUrl().substring(0, p.getUrl().lastIndexOf('/') + 1) + u;
    if (!p.client.shouldOverrideUrlLoading(p.view, u)) p.loadUrl(u);
  }
}
