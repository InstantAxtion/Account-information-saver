package com.accountvault.app;

import android.app.assist.AssistStructure;
import android.app.assist.AssistStructure.ViewNode;
import android.os.CancellationSignal;
import android.service.autofill.AutofillService;
import android.service.autofill.Dataset;
import android.service.autofill.FillCallback;
import android.service.autofill.FillContext;
import android.service.autofill.FillRequest;
import android.service.autofill.FillResponse;
import android.service.autofill.SaveCallback;
import android.service.autofill.SaveRequest;
import android.os.Build;
import android.text.InputType;
import android.util.Pair;
import android.view.View;
import android.view.ViewStructure.HtmlInfo;
import android.view.autofill.AutofillId;
import android.view.autofill.AutofillValue;
import android.widget.RemoteViews;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Offers the saved Gmail accounts when a sign-in form (eBay app, browser, ...) asks for
 * an email/username and/or password. Picking one fills the fields.
 */
public class VaultAutofillService extends AutofillService {

    private static final class Fields {
        AutofillId user;
        AutofillId pass;
        String userValue;
        String passValue;
        String site;
    }

    @Override
    public void onFillRequest(FillRequest request, CancellationSignal cancellationSignal, FillCallback callback) {
        try {
            List<FillContext> contexts = request.getFillContexts();
            AssistStructure structure = contexts.get(contexts.size() - 1).getStructure();
            if (getPackageName().equals(structure.getActivityComponent().getPackageName())) {
                callback.onSuccess(null);
                return;
            }

            Fields f = new Fields();
            for (int i = 0; i < structure.getWindowNodeCount(); i++) {
                walk(structure.getWindowNodeAt(i).getRootViewNode(), f);
            }
            if (f.user == null && f.pass == null) {
                callback.onSuccess(null);
                return;
            }

            JSONArray accounts = new JSONArray(CredentialStore.load(this));
            FillResponse.Builder response = new FillResponse.Builder();
            // No "Save password?" prompt: the app only fills saved logins.
            int added = 0;
            for (int i = 0; i < accounts.length() && added < 40; i++) {
                JSONObject a = accounts.getJSONObject(i);
                String email = a.optString("email", "");
                String password = a.optString("password", "");
                if (email.isEmpty()) continue;

                RemoteViews row = new RemoteViews(getPackageName(), R.layout.autofill_item);
                row.setTextViewText(R.id.af_title, email);
                row.setTextViewText(R.id.af_sub, f.user == null ? "Fill password  ·  Hunter's Security" : (f.pass == null ? "Fill email  ·  Hunter's Security" : "Fill email & password  ·  Hunter's Security"));

                Dataset.Builder ds = new Dataset.Builder(row);
                boolean any = false;
                if (f.user != null) {
                    ds.setValue(f.user, AutofillValue.forText(email));
                    any = true;
                }
                if (f.pass != null && !password.isEmpty()) {
                    ds.setValue(f.pass, AutofillValue.forText(password));
                    any = true;
                }
                if (any) {
                    response.addDataset(ds.build());
                    added++;
                }
            }
            callback.onSuccess(added == 0 ? null : response.build());
        } catch (Exception e) {
            callback.onSuccess(null);
        }
    }

    @Override
    public void onSaveRequest(SaveRequest request, SaveCallback callback) {
        try {
            String email = null, password = null, site = null;
            // Newest screen last: later values win (covers two-step sign-ins).
            for (FillContext ctx : request.getFillContexts()) {
                AssistStructure st = ctx.getStructure();
                Fields f = new Fields();
                for (int i = 0; i < st.getWindowNodeCount(); i++) walk(st.getWindowNodeAt(i).getRootViewNode(), f);
                if (f.userValue != null && !f.userValue.isEmpty()) email = f.userValue;
                if (f.passValue != null && !f.passValue.isEmpty()) password = f.passValue;
                if (f.site != null) site = f.site;
                else if (site == null) site = st.getActivityComponent().getPackageName();
            }
            if (password != null) CredentialStore.addPending(this, email == null ? "" : email, password, site == null ? "" : site);
            callback.onSuccess();
        } catch (Exception e) {
            callback.onFailure("Couldn't save this login");
        }
    }

    private void walk(ViewNode node, Fields f) {
        if (node == null) return;
        AutofillId id = node.getAutofillId();
        if (f.site == null && node.getWebDomain() != null) f.site = node.getWebDomain();
        if (id != null && node.getAutofillType() == View.AUTOFILL_TYPE_TEXT) {
            int kind = classify(node);
            AutofillValue v = node.getAutofillValue();
            String text = v != null && v.isText() ? v.getTextValue().toString() : null;
            if (kind == 2 && f.pass == null) { f.pass = id; f.passValue = text; }
            else if (kind == 1 && f.user == null) { f.user = id; f.userValue = text; }
        }
        for (int i = 0; i < node.getChildCount(); i++) walk(node.getChildAt(i), f);
    }

    /** 1 = email/username field, 2 = password field, 0 = neither. */
    private static int classify(ViewNode node) {
        String[] hints = node.getAutofillHints();
        if (hints != null) {
            for (String h : hints) {
                String s = h.toLowerCase(Locale.ROOT);
                if (s.contains("password")) return 2;
                if (s.contains("user") || s.contains("email")) return 1;
            }
        }

        int type = node.getInputType();
        int cls = type & InputType.TYPE_MASK_CLASS;
        int variation = type & InputType.TYPE_MASK_VARIATION;
        if (cls == InputType.TYPE_CLASS_TEXT) {
            if (variation == InputType.TYPE_TEXT_VARIATION_PASSWORD
                || variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
                || variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD) return 2;
            if (variation == InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
                || variation == InputType.TYPE_TEXT_VARIATION_WEB_EMAIL_ADDRESS) return 1;
        }

        HtmlInfo html = node.getHtmlInfo();
        if (html != null && html.getAttributes() != null) {
            for (Pair<String, String> attr : html.getAttributes()) {
                String k = attr.first == null ? "" : attr.first.toLowerCase(Locale.ROOT);
                String v = attr.second == null ? "" : attr.second.toLowerCase(Locale.ROOT);
                if (k.equals("type") && v.equals("password")) return 2;
                if (k.equals("type") && v.equals("email")) return 1;
                if (k.equals("autocomplete") && v.contains("password")) return 2;
                if (k.equals("autocomplete") && (v.contains("username") || v.contains("email"))) return 1;
                if ((k.equals("name") || k.equals("id")) && (v.contains("userid") || v.contains("email") || v.contains("username") || v.equals("login"))) return 1;
            }
        }

        String text = ((node.getIdEntry() == null ? "" : node.getIdEntry()) + " " + (node.getHint() == null ? "" : node.getHint())).toLowerCase(Locale.ROOT);
        if (text.contains("password") || text.contains("passwd")) return 2;
        if (text.contains("email") || text.contains("e-mail") || text.contains("username") || text.contains("userid") || text.contains("user_id") || text.contains("login")) return 1;
        return 0;
    }
}
