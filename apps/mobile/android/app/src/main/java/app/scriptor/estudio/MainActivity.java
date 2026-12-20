package app.scriptor.estudio;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;

public class MainActivity extends BridgeActivity
        implements ModifiedMainActivityForSocialLoginPlugin {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Plugin próprio de atualização (download do APK com progresso
        // e abertura do instalador do sistema).
        registerPlugin(ScriptorUpdatePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }

    @Override
    public void IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin() {
        // Marcador exigido pelo plugin de login social para liberar
        // escopos personalizados (drive.file) no Android.
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        // Encaminha o resultado da tela de autorização do Google
        // para os plugins do Capacitor.
        super.onActivityResult(requestCode, resultCode, data);
    }
}
