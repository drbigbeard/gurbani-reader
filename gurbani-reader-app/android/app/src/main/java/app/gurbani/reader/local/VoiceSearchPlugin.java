package app.gurbani.reader.local;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

@CapacitorPlugin(
    name = "VoiceSearch",
    permissions = @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
)
public class VoiceSearchPlugin extends Plugin {
    @PluginMethod
    public void available(PluginCall call) {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        JSObject result = new JSObject();
        result.put("available", intent.resolveActivity(getContext().getPackageManager()) != null);
        call.resolve(result);
    }

    @PluginMethod
    public void listen(PluginCall call) {
        if (getPermissionState("microphone") != com.getcapacitor.PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "permissionResult");
            return;
        }
        startListening(call);
    }

    @PermissionCallback
    private void permissionResult(PluginCall call) {
        if (getPermissionState("microphone") == com.getcapacitor.PermissionState.GRANTED) startListening(call);
        else call.reject("Microphone permission is required for voice search.");
    }

    private void startListening(PluginCall call) {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, call.getString("language", "pa-IN"));
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5);
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak a Gurbani line, Bani, or Roman spelling");
        try { startActivityForResult(call, intent, "speechResult"); }
        catch (ActivityNotFoundException error) { call.reject("No speech recognition service is installed."); }
    }

    // ── Continuous listening, used by Identify Keertan ────────────────────────────────
    // The system dictation pop-up above stops at the first pause and gives up on singing.
    // This listener stays inside the app and keeps restarting the recogniser until the time
    // is up, returning what was heard in each stretch so the app can match across all of it.
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer continuousRecognizer;
    private PluginCall continuousCall;
    private Intent continuousIntent;
    private final ArrayList<ArrayList<String>> continuousSegments = new ArrayList<>();
    private ArrayList<String> continuousPartial = new ArrayList<>();
    private long continuousDeadline;
    private boolean continuousClosing;
    private int continuousRestarts;
    private String continuousLastError = "";

    @PluginMethod
    public void listenContinuous(PluginCall call) {
        if (getPermissionState("microphone") != com.getcapacitor.PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "continuousPermissionResult");
            return;
        }
        startContinuous(call);
    }

    @PermissionCallback
    private void continuousPermissionResult(PluginCall call) {
        if (getPermissionState("microphone") == com.getcapacitor.PermissionState.GRANTED) startContinuous(call);
        else call.reject("Microphone permission is required for voice search.", "PERMISSION");
    }

    @PluginMethod
    public void stopContinuous(PluginCall call) {
        mainHandler.post(this::closeContinuous);
        call.resolve();
    }

    private void startContinuous(PluginCall call) {
        if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
            call.reject("No speech recognition service is installed.", "UNAVAILABLE");
            return;
        }
        int requested = call.getInt("maxDurationMs", 12000);
        final long duration = Math.max(3000, Math.min(30000, requested));
        final String language = call.getString("language", "pa-IN");
        mainHandler.post(() -> {
            if (continuousCall != null) finishContinuous("Another listening session replaced this one.");
            continuousCall = call;
            continuousSegments.clear();
            continuousPartial = new ArrayList<>();
            continuousClosing = false;
            continuousRestarts = 0;
            continuousLastError = "";
            continuousDeadline = System.currentTimeMillis() + duration;
            continuousIntent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            continuousIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            continuousIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
            continuousIntent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5);
            continuousIntent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            continuousIntent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
            try {
                continuousRecognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
                continuousRecognizer.setRecognitionListener(continuousListener);
                continuousRecognizer.startListening(continuousIntent);
            } catch (RuntimeException error) {
                finishContinuous("The speech recogniser could not start.");
                return;
            }
            mainHandler.postDelayed(this::closeContinuous, duration);
        });
    }

    /** Asks the recogniser for what it has so far, then ends the session shortly after. */
    private void closeContinuous() {
        if (continuousCall == null || continuousClosing) return;
        continuousClosing = true;
        try { if (continuousRecognizer != null) continuousRecognizer.stopListening(); } catch (RuntimeException ignored) { }
        mainHandler.postDelayed(() -> finishContinuous(null), 1500);
    }

    private void restartOrFinish() {
        if (continuousCall == null) return;
        boolean timeLeft = System.currentTimeMillis() < continuousDeadline - 1200;
        if (continuousClosing || !timeLeft || continuousRestarts >= 40) { finishContinuous(null); return; }
        continuousRestarts += 1;
        mainHandler.postDelayed(() -> {
            if (continuousCall == null || continuousClosing || continuousRecognizer == null) return;
            try { continuousRecognizer.startListening(continuousIntent); }
            catch (RuntimeException error) { finishContinuous(null); }
        }, 120);
    }

    private void finishContinuous(String failure) {
        PluginCall call = continuousCall;
        if (call == null) return;
        continuousCall = null;
        mainHandler.removeCallbacksAndMessages(null);
        try { if (continuousRecognizer != null) { continuousRecognizer.cancel(); continuousRecognizer.destroy(); } }
        catch (RuntimeException ignored) { }
        continuousRecognizer = null;
        if (!continuousPartial.isEmpty()) continuousSegments.add(continuousPartial);
        continuousPartial = new ArrayList<>();
        if (continuousSegments.isEmpty()) {
            // NO_MATCH: it listened and recognised nothing. FAILED: the recogniser itself did not work.
            if (failure != null) call.reject(failure, "FAILED");
            else if (!continuousLastError.isEmpty()) call.reject(continuousLastError, "FAILED");
            else call.reject("No Gurbani was recognised in what was heard.", "NO_MATCH");
            return;
        }
        JSArray segments = new JSArray();
        for (ArrayList<String> segment : continuousSegments) segments.put(new JSArray(segment));
        JSObject result = new JSObject();
        result.put("segments", segments);
        call.resolve(result);
    }

    private static ArrayList<String> spoken(Bundle bundle) {
        ArrayList<String> out = new ArrayList<>();
        ArrayList<String> found = bundle == null ? null : bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (found != null) for (String text : found) if (text != null && !text.trim().isEmpty()) out.add(text.trim());
        return out;
    }

    private final RecognitionListener continuousListener = new RecognitionListener() {
        @Override public void onResults(Bundle results) {
            ArrayList<String> heard = spoken(results);
            if (heard.isEmpty()) heard = continuousPartial;
            if (!heard.isEmpty()) continuousSegments.add(heard);
            continuousPartial = new ArrayList<>();
            restartOrFinish();
        }
        @Override public void onPartialResults(Bundle partialResults) {
            ArrayList<String> heard = spoken(partialResults);
            if (!heard.isEmpty()) continuousPartial = heard;
        }
        @Override public void onError(int error) {
            if (continuousCall == null) return;
            if (!continuousPartial.isEmpty()) { continuousSegments.add(continuousPartial); continuousPartial = new ArrayList<>(); }
            switch (error) {
                case SpeechRecognizer.ERROR_NO_MATCH:
                case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                case SpeechRecognizer.ERROR_CLIENT:
                    restartOrFinish();
                    return;
                case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                    continuousLastError = "Microphone permission is required for voice search.";
                    break;
                case SpeechRecognizer.ERROR_NETWORK:
                case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                case SpeechRecognizer.ERROR_SERVER:
                    continuousLastError = "The phone's Punjabi recogniser needs an internet connection or the Punjabi language pack.";
                    break;
                case 12: // ERROR_LANGUAGE_NOT_SUPPORTED
                case 13: // ERROR_LANGUAGE_UNAVAILABLE
                    continuousLastError = "Punjabi speech recognition is not installed on this phone.";
                    break;
                default:
                    continuousLastError = "The speech recogniser stopped (code " + error + ").";
            }
            finishContinuous(null);
        }
        @Override public void onReadyForSpeech(Bundle params) { }
        @Override public void onBeginningOfSpeech() { }
        @Override public void onRmsChanged(float rmsdB) { }
        @Override public void onBufferReceived(byte[] buffer) { }
        @Override public void onEndOfSpeech() { }
        @Override public void onEvent(int eventType, Bundle params) { }
    };

    @Override
    protected void handleOnDestroy() {
        mainHandler.post(() -> finishContinuous("Listening was interrupted."));
        super.handleOnDestroy();
    }

    @ActivityCallback
    private void speechResult(PluginCall call, ActivityResult activityResult) {
        if (call == null) return;
        Intent data = activityResult.getData();
        if (activityResult.getResultCode() != Activity.RESULT_OK || data == null) {
            call.reject("Voice search was cancelled.", "CANCELLED"); return;
        }
        ArrayList<String> matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        JSObject result = new JSObject(); result.put("matches", new JSArray(matches == null ? new ArrayList<>() : matches));
        call.resolve(result);
    }
}
