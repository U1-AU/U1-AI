package au.u1ai.companion;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.widget.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.SSLException;
import org.json.JSONArray;
import org.json.JSONObject;

/** Native Android views; no WebView or stored transcripts. All network work is foreground initiated. */
public final class MainActivity extends Activity {
    private static final int SILVER = Color.rgb(215, 227, 239), CYAN = Color.rgb(78, 228, 245);
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private CredentialStore vault;
    private PhoneClient client;
    private LinearLayout column;
    private TextView status, transcript;
    private EditText address, fingerprint, code, composer;
    private Spinner chats;
    private String[] ids = new String[]{null};
    private String chat, pairingId;
    private boolean busy, working;
    private final java.util.ArrayList<Button> buttons = new java.util.ArrayList<>();

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        vault = new CredentialStore(this);
        pairingScreen("Use Settings → Phone on your U1 computer to pair.");
        run(() -> {
            PhoneClient savedClient;
            try { savedClient = vault.read(); }
            catch (Exception e) {
                vault.clear();
                return () -> pairingScreen("Stored pairing could not be opened. Remove the old phone on your computer, then pair again.");
            }
            if (savedClient == null) return () -> {};
            client = savedClient;
            return () -> {
                workspace();
                refresh();
            };
        });
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (!WidgetActionPolicy.NEW_CHAT.equals(intent.getAction())) return;
        boolean draft = composer != null && composer.getText().length() > 0;
        if (!WidgetActionPolicy.canSelectNewChat(client != null, busy, working, draft)) {
            if (status != null) status.setText(client == null ? "Pair with your computer before opening a new chat."
                    : "Finish your current draft or answer first, then choose New chat.");
            return;
        }
        chat = null;
        refresh();
        if (composer != null) composer.requestFocus();
    }

    private int dp(float value) { return Math.round(value * getResources().getDisplayMetrics().density); }
    private void layout(String subtitle) {
        buttons.clear();
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setSaveEnabled(false);
        scroll.setClipToPadding(false);
        scroll.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setPadding(dp(22), dp(24), dp(22), dp(28));
        column.setBackgroundColor(Color.rgb(9,24,44));
        column.setSaveEnabled(false);
        scroll.addView(column);
        setContentView(scroll);
        scroll.requestApplyInsets();
        label("U1 AI", 32, CYAN);
        label(subtitle, 16, SILVER);
    }
    private TextView label(String value, int size, int color) {
        TextView text = new TextView(this);
        text.setText(value); text.setTextSize(size); text.setTextColor(color);
        text.setPadding(0,dp(7),0,dp(7));
        text.setSaveEnabled(false);
        column.addView(text);
        return text;
    }
    private EditText field(String hint, int input, int lines) {
        EditText edit = new EditText(this);
        edit.setHint(hint); edit.setContentDescription(hint); edit.setTextColor(SILVER);
        edit.setHintTextColor(Color.rgb(157, 177, 197));
        edit.setInputType(input); edit.setMinLines(lines); edit.setSaveEnabled(false);
        column.addView(edit,new LinearLayout.LayoutParams(-1,-2));
        return edit;
    }
    private Button button(String title, View.OnClickListener click) {
        Button b = new Button(this);
        b.setText(title); b.setAllCaps(false); b.setOnClickListener(click);
        b.setEnabled(!busy);
        column.addView(b,new LinearLayout.LayoutParams(-1,-2));
        buttons.add(b);
        return b;
    }
    private void pairingScreen(String message) {
        chat = pairingId = null; working = false;
        layout("Native nearby companion");
        label("On your computer, open U1 AI → Settings → Phone. Switch it on, create a pairing code, and copy the computer’s exact certificate fingerprint. Use an IPv4 address shown there, such as 192.168.x.x, not a public address.", 14, SILVER);
        address = field("https://192.168.x.x:4322", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI, 1);
        fingerprint = field("SHA-256 certificate fingerprint", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS, 2);
        code = field("Eight-digit code", InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD, 1);
        status = label(message,14,CYAN);
        button("Pair securely", ignored -> {
            try {
                String origin = MobilePolicy.origin(address.getText().toString());
                String pin = MobilePolicy.fingerprint(fingerprint.getText().toString());
                String pairingCode = MobilePolicy.code(code.getText().toString());
                code.setText("");
                new AlertDialog.Builder(this).setTitle("Verify the computer")
                    .setMessage("Only continue if you read this fingerprint directly from the U1 computer and it matches exactly.\n\n" + pin)
                    .setNegativeButton("Cancel", null)
                    .setPositiveButton("Pair", (d,w) -> run(() -> {
                        PhoneClient next = new PhoneClient(origin,pin,null);
                        next.pair(pairingCode);
                        JSONObject view = next.view(null);
                        try { vault.save(next); }
                        catch (Exception e) {
                            try { next.leave(); } catch (Exception ignoredFailure) {}
                            throw new IllegalStateException("Secure storage failed. Remove the device on your computer and try again.");
                        }
                        client = next;
                        return () -> { workspace(); showView(view); };
                    })).show();
            } catch (IllegalArgumentException e) { status.setText(e.getMessage()); }
        });
        label("No cloud login • No desktop password • No certificate bypass", 12, SILVER);
    }

    private void workspace() {
        layout("Paired to your own computer");
        status = label("Connect to your computer to see chats.", 14, CYAN);
        chats = new Spinner(this);
        chats.setContentDescription("Choose a conversation");
        chats.setSaveEnabled(false);
        column.addView(chats);
        button("Open conversation", ignored -> {
            if (chats.getSelectedItemPosition() < 0) return;
            chat = ids[chats.getSelectedItemPosition()];
            refresh();
        });
        button("Refresh", ignored -> refresh());
        transcript = label("", 16, SILVER);
        composer = field("Ask U1 AI", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE, 3);
        button("Send", ignored -> send());
        button("Stop answer", ignored -> {
            if (chat == null) return;
            String selected = chat;
            run(() -> { client.stop(selected); JSONObject view = client.view(selected); return () -> showView(view); });
        });
        button("Disconnect from computer", ignored -> new AlertDialog.Builder(this).setTitle("Remove this phone?")
                .setMessage("This revokes the pairing on the computer and removes the encrypted credential here.")
                .setNegativeButton("Cancel", null).setPositiveButton("Disconnect", (dialog, which) ->
                    run(() -> { client.leave(); vault.clear(); client = null; return () -> pairingScreen("Disconnected."); })).show());
        button("Forget local pairing", ignored -> new AlertDialog.Builder(this).setTitle("Forget only on this phone?")
                .setMessage("Use this if your computer is unavailable or the certificate changed. Also remove the old phone under Settings → Phone on your computer.")
                .setNegativeButton("Cancel",null).setPositiveButton("Forget", (dialog, which) ->
                        run(() -> { vault.clear(); client=null; return () -> pairingScreen("Local pairing removed. Revoke the old phone on the computer."); })).show());
        label("Tool approvals remain on the desktop. Refresh to view new messages. No offline message storage.", 12, SILVER);
    }
    private void send() {
        if (client == null || pairingId == null) { status.setText("Refresh before sending."); return; }
        String text = composer.getText().toString().trim();
        if (text.isEmpty() || text.length() > 20000) { status.setText("Write a message of 1–20,000 characters."); return; }
        if (working) { status.setText("Wait for the answer to finish, then refresh."); return; }
        String selected = chat, pair = pairingId;
        run(() -> {
            String newChat = client.ask(pair, selected, text);
            return () -> {
                chat = newChat;
                composer.setText("");
                working = true;
                refresh();
            };
        });
    }
    private void refresh() {
        if (client == null || busy) return;
        String selected = chat;
        run(() -> { JSONObject view = client.view(selected); return () -> showView(view); });
    }
    private void showView(JSONObject view) {
        pairingId = view.optString("pairingId",null);
        if (pairingId == null || !pairingId.matches("[a-f0-9-]{36}")) { status.setText("Unsupported computer response. Update U1 AI."); return; }
        JSONArray list = view.optJSONArray("chats");
        int count = list == null ? 0 : Math.min(40,list.length());
        ids = new String[count+1];
        String[] titles = new String[count+1]; titles[0] = "＋ New chat";
        int selected = 0;
        for (int i=0;i<count;i++) {
            JSONObject item = list.optJSONObject(i);
            ids[i+1] = item == null ? null : item.optString("id",null);
            titles[i+1] = item == null ? "Conversation" : item.optString("title","Conversation");
            if (chat != null && chat.equals(ids[i+1])) selected=i+1;
        }
        ArrayAdapter<String> adapter = new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item,titles);
        chats.setAdapter(adapter);
        chats.setSelection(selected);
        JSONObject current = view.optJSONObject("chat");
        if (current == null) chat = null;
        working = current != null && current.optBoolean("working");
        status.setText(view.optString("computer","Your computer") + (working ? " · Working — refresh for results" : " · Connected"));
        StringBuilder text = new StringBuilder();
        if (current != null) {
            JSONArray messages = current.optJSONArray("messages");
            if (messages != null) for (int i=0;i<Math.min(30,messages.length());i++) {
                JSONObject message = messages.optJSONObject(i);
                if (message == null) continue;
                text.append("user".equals(message.optString("role")) ? "You" : "U1 AI").append("\n");
                text.append(message.optString("text","")).append("\n");
                String error = message.optString("error","");
                if (!error.isEmpty()) text.append("Message failed. Review it on your computer.\n");
                text.append("\n");
            }
        }
        transcript.setText(text.length()==0 ? "Start a conversation or choose an existing chat." : text.toString());
        transcript.setTextIsSelectable(true);
    }

    interface Work { Runnable execute() throws Exception; }
    private void run(Work work) {
        if (busy || isDestroyed() || isFinishing()) return;
        busy = true; for (Button b : buttons) b.setEnabled(false);
        network.submit(() -> {
            Runnable success;
            try { success = work.execute(); }
            catch (Exception e) {
                if (e instanceof PhoneClient.Refused && ((PhoneClient.Refused)e).status == 401) {
                    try { vault.clear(); client=null; success=() -> pairingScreen("Pair again: the computer removed this phone."); }
                    catch (Exception error) { success=() -> status.setText("Could not clear the old encrypted credential. Use Forget local pairing."); }
                } else {
                    String detail = e instanceof PhoneClient.Refused || e instanceof IllegalArgumentException || e instanceof IllegalStateException
                        ? e.getMessage()
                        : e instanceof SSLException ? "Secure certificate or hostname verification failed. Check the computer’s fingerprint. Re-pair if it changed."
                        : "Computer unreachable or response invalid. Check your Wi-Fi and U1 AI before retrying; a sent request may already have arrived.";
                    success=() -> status.setText(detail);
                }
            }
            Runnable callback=success;
            runOnUiThread(() -> {
                if (isDestroyed() || isFinishing()) return;
                busy=false; for (Button b : buttons) b.setEnabled(true);
                callback.run();
            });
        });
    }
    @Override protected void onDestroy() { super.onDestroy(); network.shutdownNow(); }
}
