package com.ancylostoma.tutor;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import org.json.JSONObject;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Copia automática de los datos en un archivo elegido por el tutor (por ejemplo, en Google Drive).
 * El archivo se elige una vez con el selector de Android y se reescribe cada vez que cambian los datos.
 */
final class CopiaAutomatica {

  private static final String PREFS = "copia_automatica";
  private static final ExecutorService ESCRITOR = Executors.newSingleThreadExecutor();

  private CopiaAutomatica() {}

  private static SharedPreferences prefs(Context c) {
    return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
  }

  /** Guarda el archivo elegido y conserva el permiso de escritura aunque se reinicie el teléfono. */
  static void elegido(Context c, Uri uri) {
    c.getContentResolver().takePersistableUriPermission(uri,
        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
    prefs(c).edit()
        .putString("uri", uri.toString())
        .putString("lugar", describir(c, uri))
        .remove("error")
        .apply();
  }

  static void quitar(Context c) {
    String uri = prefs(c).getString("uri", null);
    if (uri != null) {
      try {
        c.getContentResolver().releasePersistableUriPermission(Uri.parse(uri),
            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
      } catch (Exception ignorada) {
        // El permiso ya no existía.
      }
    }
    prefs(c).edit().clear().apply();
  }

  /** {activo, lugar, ultimo (ms), error} para mostrarlo en Ajustes. */
  static String info(Context c) {
    SharedPreferences p = prefs(c);
    JSONObject o = new JSONObject();
    try {
      o.put("activo", p.getString("uri", null) != null);
      o.put("lugar", p.getString("lugar", ""));
      o.put("ultimo", p.getLong("ultimo", 0));
      o.put("error", p.getString("error", ""));
    } catch (Exception ignorada) {
      // JSONObject.put solo falla con números no válidos.
    }
    return o.toString();
  }

  /** Escribe en segundo plano para no trabar la pantalla (Drive puede tardar). */
  static void escribir(Context c, String json) {
    final Context app = c.getApplicationContext();
    final String uri = prefs(app).getString("uri", null);
    if (uri == null || json == null || !json.contains("\"alumnos\"")) return;
    ESCRITOR.execute(() -> {
      byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
      try {
        OutputStream out;
        try {
          out = app.getContentResolver().openOutputStream(Uri.parse(uri), "wt");
        } catch (Exception sinTruncar) {
          out = app.getContentResolver().openOutputStream(Uri.parse(uri), "w");
        }
        if (out == null) throw new IllegalStateException("el archivo no se pudo abrir");
        try (OutputStream o = out) {
          o.write(bytes);
        }
        prefs(app).edit().putLong("ultimo", System.currentTimeMillis()).remove("error").apply();
      } catch (Exception e) {
        String motivo = e instanceof SecurityException
            ? "se perdió el permiso sobre el archivo; elígelo de nuevo"
            : String.valueOf(e.getMessage());
        prefs(app).edit().putString("error", motivo).apply();
      }
    });
  }

  private static String describir(Context c, Uri uri) {
    String nombre = "respaldo";
    try (Cursor cur = c.getContentResolver().query(uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
      if (cur != null && cur.moveToFirst()) nombre = cur.getString(0);
    } catch (Exception ignorada) {
      // Algunos proveedores no dan el nombre.
    }
    String autoridad = String.valueOf(uri.getAuthority());
    String donde = autoridad.contains("google.android.apps.docs") ? "Google Drive"
        : autoridad.contains("onedrive") ? "OneDrive"
        : autoridad.contains("dropbox") ? "Dropbox"
        : autoridad.contains("externalstorage") || autoridad.contains("downloads") ? "este teléfono"
        : autoridad;
    return nombre + " (" + donde + ")";
  }
}
