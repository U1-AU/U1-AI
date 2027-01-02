package au.u1ai.companion;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

/** Native home-screen widget. Static labels and immutable explicit activity actions only. */
public final class QuickLaunchWidget extends AppWidgetProvider {
    private static PendingIntent launch(Context context, String action, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class).setAction(action)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, requestCode, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] widgetIds) {
        for (int widgetId : widgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.u1_quick_launch_widget);
            views.setOnClickPendingIntent(R.id.widget_open, launch(context, WidgetActionPolicy.OPEN, 1));
            views.setOnClickPendingIntent(R.id.widget_new_chat, launch(context, WidgetActionPolicy.NEW_CHAT, 2));
            manager.updateAppWidget(widgetId, views);
        }
    }
}
