package com.accountvault.app;

import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import android.view.autofill.AutofillManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Lets the web app hand its account list to the autofill service and open the system setting. */
@CapacitorPlugin(name = "AutofillBridge")
public class AutofillBridgePlugin extends Plugin {

    @PluginMethod
    public void setCredentials(PluginCall call) {
        try {
            CredentialStore.save(getContext(), call.getString("json", "[]"));
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not save autofill data", e);
        }
    }

    /** Logins saved from Android's save prompt since the app last asked. */
    @PluginMethod
    public void takePending(PluginCall call) {
        try {
            JSObject r = new JSObject();
            r.put("json", CredentialStore.takePending(getContext()));
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Could not read saved logins", e);
        }
    }

    @PluginMethod
    public void clear(PluginCall call) {
        CredentialStore.clear(getContext());
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        AutofillManager am = getContext().getSystemService(AutofillManager.class);
        JSObject r = new JSObject();
        r.put("supported", am != null && am.isAutofillSupported());
        r.put("enabled", am != null && am.hasEnabledAutofillServices());
        call.resolve(r);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_REQUEST_SET_AUTOFILL_SERVICE);
        i.setData(Uri.parse("package:" + getContext().getPackageName()));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(i);
        } catch (Exception e) {
            Intent fallback = new Intent(Settings.ACTION_SETTINGS);
            fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(fallback);
        }
        call.resolve();
    }
}
