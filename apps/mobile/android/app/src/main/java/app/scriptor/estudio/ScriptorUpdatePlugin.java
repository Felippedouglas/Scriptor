package app.scriptor.estudio;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Atualização dentro do aplicativo: baixa o APK da nova versão com
 * progresso (evento "downloadProgress") e, após confirmação da pessoa
 * na interface, abre o instalador do sistema. O Android sempre pede a
 * confirmação final da instalação e, na primeira vez, a permissão
 * "instalar aplicativos desconhecidos" para o Scriptor.
 */
@CapacitorPlugin(name = "ScriptorUpdate")
public class ScriptorUpdatePlugin extends Plugin {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean cancelled = false;

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        String fileName = call.getString("fileName", "Scriptor-atualizacao.apk");
        if (url == null || url.isEmpty()) {
            call.reject("Endereço de download ausente.");
            return;
        }
        cancelled = false;
        executor.execute(() -> {
            HttpURLConnection connection = null;
            try {
                Context context = getContext();
                File dir = new File(context.getCacheDir(), "updates");
                if (!dir.exists() && !dir.mkdirs()) {
                    call.reject("Não foi possível preparar o download.");
                    return;
                }
                // Nome simples, sem caminho, para ficar dentro de updates/.
                String safeName = new File(fileName).getName();
                File target = new File(dir, safeName);
                File partial = new File(dir, safeName + ".part");

                connection = (HttpURLConnection) new URL(url).openConnection();
                connection.setInstanceFollowRedirects(true);
                connection.setConnectTimeout(20000);
                connection.setReadTimeout(30000);
                connection.setRequestProperty("User-Agent", "Scriptor-Android");
                int status = connection.getResponseCode();
                if (status < 200 || status >= 300) {
                    call.reject("O download respondeu com erro " + status + ".");
                    return;
                }
                long total = connection.getContentLengthLong();
                long downloaded = 0;
                long lastNotified = 0;
                byte[] buffer = new byte[64 * 1024];
                try (InputStream in = connection.getInputStream();
                     FileOutputStream out = new FileOutputStream(partial)) {
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        if (cancelled) {
                            out.close();
                            //noinspection ResultOfMethodCallIgnored
                            partial.delete();
                            call.reject("Download cancelado.", "CANCELLED");
                            return;
                        }
                        out.write(buffer, 0, read);
                        downloaded += read;
                        if (downloaded - lastNotified >= 128 * 1024 || downloaded == total) {
                            lastNotified = downloaded;
                            JSObject progress = new JSObject();
                            progress.put("downloaded", downloaded);
                            progress.put("total", total);
                            progress.put("percent", total > 0
                                    ? Math.min(100, (int) (downloaded * 100 / total)) : -1);
                            notifyListeners("downloadProgress", progress);
                        }
                    }
                }
                if (target.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    target.delete();
                }
                if (!partial.renameTo(target)) {
                    call.reject("Não foi possível concluir o download.");
                    return;
                }
                JSObject result = new JSObject();
                result.put("path", target.getAbsolutePath());
                result.put("size", target.length());
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Falha no download da atualização: " + e.getMessage(), e);
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        cancelled = true;
        call.resolve();
    }

    @PluginMethod
    public void install(PluginCall call) {
        String path = call.getString("path");
        if (path == null || path.isEmpty()) {
            call.reject("Arquivo de atualização ausente.");
            return;
        }
        Context context = getContext();
        File apk = new File(path);
        if (!apk.exists()) {
            call.reject("Arquivo de atualização não encontrado. Baixe novamente.");
            return;
        }
        // Android 8+: instalar fora da loja exige permissão por aplicativo.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !context.getPackageManager().canRequestPackageInstalls()) {
            Intent settings = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + context.getPackageName()));
            settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(settings);
            JSObject result = new JSObject();
            result.put("needsPermission", true);
            call.resolve(result);
            return;
        }
        Uri uri = FileProvider.getUriForFile(
                context, context.getPackageName() + ".fileprovider", apk);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        context.startActivity(intent);
        JSObject result = new JSObject();
        result.put("needsPermission", false);
        call.resolve(result);
    }

    /**
     * Grava o arquivo exportado na pasta Downloads do aparelho, visível
     * no app Arquivos. Android 10+: MediaStore, sem permissão. Antes:
     * pasta Downloads externa do app (também visível no Arquivos).
     */
    @PluginMethod
    public void saveExport(PluginCall call) {
        String fileName = new File(call.getString("fileName", "livro")).getName();
        String base64 = call.getString("base64");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        if (base64 == null) {
            call.reject("Arquivo exportado ausente.");
            return;
        }
        executor.execute(() -> {
            try {
                Context context = getContext();
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                JSObject result = new JSObject();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = context.getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                    values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                    values.put(MediaStore.Downloads.RELATIVE_PATH,
                            Environment.DIRECTORY_DOWNLOADS);
                    values.put(MediaStore.Downloads.IS_PENDING, 1);
                    Uri uri = resolver.insert(
                            MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) throw new Exception("Downloads indisponível.");
                    try (OutputStream out = resolver.openOutputStream(uri)) {
                        if (out == null) throw new Exception("Downloads indisponível.");
                        out.write(bytes);
                    }
                    values.clear();
                    values.put(MediaStore.Downloads.IS_PENDING, 0);
                    resolver.update(uri, values, null, null);
                    // Se já existe arquivo com esse nome em Downloads, o
                    // Android salva como "nome (1).ext" sem avisar. Devolve
                    // o nome real gravado: anunciar o nome pedido fazia a
                    // pessoa abrir o arquivo antigo achando que era o novo.
                    String savedName = fileName;
                    try (Cursor cursor = resolver.query(uri,
                            new String[]{MediaStore.Downloads.DISPLAY_NAME},
                            null, null, null)) {
                        if (cursor != null && cursor.moveToFirst()) {
                            String actual = cursor.getString(0);
                            if (actual != null && !actual.isEmpty()) savedName = actual;
                        }
                    }
                    result.put("uri", uri.toString());
                    result.put("fileName", savedName);
                    result.put("location", "Downloads");
                } else {
                    File dir = context.getExternalFilesDir(
                            Environment.DIRECTORY_DOWNLOADS);
                    if (dir == null) throw new Exception("Downloads indisponível.");
                    if (!dir.exists() && !dir.mkdirs()) {
                        throw new Exception("Downloads indisponível.");
                    }
                    File target = uniqueFile(dir, fileName);
                    try (FileOutputStream out = new FileOutputStream(target)) {
                        out.write(bytes);
                    }
                    result.put("path", target.getAbsolutePath());
                    result.put("fileName", target.getName());
                    result.put("location", "Downloads do Scriptor (app Arquivos)");
                }
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Não foi possível salvar o arquivo exportado: "
                        + e.getMessage(), e);
            }
        });
    }

    private File uniqueFile(File dir, String fileName) {
        File target = new File(dir, fileName);
        if (!target.exists()) return target;
        int dot = fileName.lastIndexOf('.');
        String base = dot > 0 ? fileName.substring(0, dot) : fileName;
        String ext = dot > 0 ? fileName.substring(dot) : "";
        for (int i = 1; ; i++) {
            target = new File(dir, base + " (" + i + ")" + ext);
            if (!target.exists()) return target;
        }
    }

    private Uri exportUri(PluginCall call) throws Exception {
        String uri = call.getString("uri");
        if (uri != null && !uri.isEmpty()) return Uri.parse(uri);
        String path = call.getString("path");
        if (path == null || path.isEmpty()) {
            throw new Exception("Arquivo exportado ausente.");
        }
        File file = new File(path);
        if (!file.exists()) throw new Exception("Arquivo exportado não encontrado.");
        Context context = getContext();
        return FileProvider.getUriForFile(
                context, context.getPackageName() + ".fileprovider", file);
    }

    /** Abre o arquivo exportado com o aplicativo padrão do aparelho. */
    @PluginMethod
    public void openExport(PluginCall call) {
        String mimeType = call.getString("mimeType", "*/*");
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(exportUri(call), mimeType);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Nenhum aplicativo no aparelho abre este formato.", e);
        }
    }

    /** Abre a pasta Downloads no aplicativo de arquivos do aparelho. */
    @PluginMethod
    public void openExportFolder(PluginCall call) {
        Context context = getContext();
        // Pasta Downloads no gerenciador de arquivos (DocumentsUI).
        Uri downloads = Uri.parse("content://com.android.externalstorage"
                + ".documents/document/primary%3ADownload");
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(downloads, "vnd.android.document/directory");
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            context.startActivity(intent);
            call.resolve();
            return;
        } catch (Exception ignored) {
            // Alguns aparelhos não têm DocumentsUI; tenta a coleção Downloads.
        }
        try {
            Intent fallback = new Intent(Intent.ACTION_VIEW);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                fallback.setData(MediaStore.Downloads.EXTERNAL_CONTENT_URI);
            } else {
                fallback.setDataAndType(Uri.fromFile(Environment
                        .getExternalStoragePublicDirectory(
                                Environment.DIRECTORY_DOWNLOADS)),
                        "vnd.android.document/directory");
            }
            fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            context.startActivity(fallback);
            call.resolve();
        } catch (Exception e) {
            call.reject("Não foi possível abrir a pasta Downloads.", e);
        }
    }

    /** Compartilha o arquivo exportado pela folha do sistema. */
    @PluginMethod
    public void shareExport(PluginCall call) {
        String mimeType = call.getString("mimeType", "*/*");
        String fileName = call.getString("fileName", "livro");
        try {
            Intent intent = new Intent(Intent.ACTION_SEND);
            intent.setType(mimeType);
            intent.putExtra(Intent.EXTRA_STREAM, exportUri(call));
            intent.putExtra(Intent.EXTRA_SUBJECT, fileName);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(intent, fileName);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("Não foi possível compartilhar o arquivo.", e);
        }
    }
}
