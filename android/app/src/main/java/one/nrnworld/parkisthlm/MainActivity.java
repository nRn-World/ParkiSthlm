package one.nrnworld.parkisthlm;

import android.os.Bundle;
import android.webkit.WebSettings;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private InAppUpdateHelper inAppUpdateHelper;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PaymentAppLauncherPlugin.class);
        super.onCreate(savedInstanceState);

        // Appen har en tät kartlayout med fasta etikettstorlekar. Systemets
        // textstorlek får inte blåsa upp gränssnittet – då klipps texter och
        // menyraden tappar formen (t.ex. vid 200 %). Samma typografi ska gälla
        // i ljust och mörkt tema och på alla enheter.
        WebSettings settings = getBridge().getWebView().getSettings();
        settings.setTextZoom(100);

        inAppUpdateHelper = new InAppUpdateHelper(this);
        inAppUpdateHelper.checkForUpdate();
    }

    @Override
    public void onResume() {
        super.onResume();
        if (inAppUpdateHelper != null) {
            inAppUpdateHelper.onResume();
        }
    }

    @Override
    public void onDestroy() {
        if (inAppUpdateHelper != null) {
            inAppUpdateHelper.onDestroy();
        }
        super.onDestroy();
    }
}
