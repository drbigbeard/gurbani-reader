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
    private String continuousLastCode = "FAILED";
    // Each listen has its own number. A recogniser callback or a timer that belongs to an
    // earlier listen is ignored, so a late result can never be taken for the present one.
    private int continuousSession;
    private volatile PluginCall pendingPermission;
    private volatile boolean backgrounded;
    @Override
    protected void handleOnStart() {
        super.handleOnStart();
        backgrounded = false;
    }
    // A timed record of what the recogniser did, sent to the app as it happens (event
    // "listenEvent"), so a test screen can show how long it really listened.
    private long continuousStartedAt;
    private float continuousPeakLevel = -100f;
    private long continuousLevelSentAt;

    private void logEvent(String type, String text, Integer code, ArrayList<String> alternatives) {
        JSObject event = new JSObject();
        event.put("type", type);
        event.put("ms", System.currentTimeMillis() - continuousStartedAt);
        if (text != null) event.put("text", text);
        if (code != null) event.put("code", code.intValue());
        if (alternatives != null) event.put("alternatives", new JSArray(alternatives));
        notifyListeners("listenEvent", event);
    }

    private void logEvent(String type) { logEvent(type, null, null, null); }

    private String recogniserName() {
        try {
            String name = android.provider.Settings.Secure.getString(
                getContext().getContentResolver(), "voice_recognition_service");
            return name == null ? "" : name;
        } catch (RuntimeException error) { return ""; }
    }

    // The phone's recogniser plays a beep each time it starts, and this listener restarts it
    // after every pause. In a Gurdwara that is not acceptable, so the phone's own sounds are
    // silenced for the length of one listen (30 seconds at most) and put back the moment it
    // ends. Only streams this code silenced are restored, so a stream the user had already
    // muted stays muted. (Brought back from 0.17.0-beta.4, where the owner heard no beep.)
    private static final int[] BEEP_STREAMS = {
        android.media.AudioManager.STREAM_MUSIC,
        android.media.AudioManager.STREAM_SYSTEM,
        android.media.AudioManager.STREAM_NOTIFICATION,
    };
    private static final String[] BEEP_STREAM_NAMES = { "media", "system", "notifications" };
    private static final String BEEP_STORE = "voice_search_quietening";
    private static final String BEEP_KEY = "silenced_streams";
    private final ArrayList<Integer> silencedStreams = new ArrayList<>();
    private final Handler beepHandler = new Handler(Looper.getMainLooper());

    private android.media.AudioManager audioManager() {
        return (android.media.AudioManager) getContext().getSystemService(android.content.Context.AUDIO_SERVICE);
    }

    /** Written down as well as remembered, so sounds silenced by a listen that was cut off
     *  (the app closed or stopped by the phone) are still put back the next time it opens. */
    private void recordSilenced() {
        StringBuilder text = new StringBuilder();
        for (int stream : silencedStreams) { if (text.length() > 0) text.append(','); text.append(stream); }
        try {
            getContext().getSharedPreferences(BEEP_STORE, android.content.Context.MODE_PRIVATE)
                .edit().putString(BEEP_KEY, text.toString()).commit();
        } catch (RuntimeException ignored) { }
    }

    @Override
    public void load() {
        super.load();
        try {
            String left = getContext().getSharedPreferences(BEEP_STORE, android.content.Context.MODE_PRIVATE)
                .getString(BEEP_KEY, "");
            if (left == null || left.isEmpty()) return;
            for (String part : left.split(",")) {
                try { silencedStreams.add(Integer.parseInt(part.trim())); } catch (NumberFormatException ignored) { }
            }
            restoreBeep();
        } catch (RuntimeException ignored) { }
    }

    private void silenceBeep() {
        android.media.AudioManager audio = audioManager();
        if (audio == null) return;
        beepHandler.removeCallbacksAndMessages(null); // a restore still pending from the last listen
        // Something is playing on this phone itself (keertan from its own speaker, say):
        // silencing media would stop the very sound being listened to, so media is left alone.
        boolean playing = false;
        try { playing = audio.isMusicActive(); } catch (RuntimeException ignored) { }
        ArrayList<String> names = new ArrayList<>();
        for (int index = 0; index < BEEP_STREAMS.length; index += 1)
            if (silencedStreams.contains(BEEP_STREAMS[index])) names.add(BEEP_STREAM_NAMES[index]);
        for (int index = 0; index < BEEP_STREAMS.length; index += 1) {
            int stream = BEEP_STREAMS[index];
            try {
                if (silencedStreams.contains(stream) || audio.isStreamMute(stream)) continue;
                if (playing && stream == android.media.AudioManager.STREAM_MUSIC) continue;
                audio.adjustStreamVolume(stream, android.media.AudioManager.ADJUST_MUTE, 0);
                if (audio.isStreamMute(stream)) { silencedStreams.add(stream); names.add(BEEP_STREAM_NAMES[index]); }
            } catch (RuntimeException ignored) {
                // Do Not Disturb can forbid changing a stream; the others are still tried.
            }
        }
        recordSilenced();
        logEvent("sounds-silenced", names.isEmpty() ? "none" : String.join(", ", names), null, null);
    }

    private void restoreBeep() {
        if (silencedStreams.isEmpty()) return;
        android.media.AudioManager audio = audioManager();
        ArrayList<Integer> stillSilenced = new ArrayList<>();
        for (int stream : silencedStreams) {
            try {
                if (audio == null) { stillSilenced.add(stream); continue; }
                if (audio.isStreamMute(stream)) audio.adjustStreamVolume(stream, android.media.AudioManager.ADJUST_UNMUTE, 0);
                if (audio.isStreamMute(stream)) stillSilenced.add(stream);
            }
            catch (RuntimeException error) { stillSilenced.add(stream); }
        }
        silencedStreams.clear();
        silencedStreams.addAll(stillSilenced);
        recordSilenced();
    }

    private static String errorName(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: return "network timed out";
            case SpeechRecognizer.ERROR_NETWORK: return "network";
            case SpeechRecognizer.ERROR_AUDIO: return "audio recording";
            case SpeechRecognizer.ERROR_SERVER: return "server";
            case SpeechRecognizer.ERROR_CLIENT: return "client";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: return "no speech heard in time";
            case SpeechRecognizer.ERROR_NO_MATCH: return "nothing recognised";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: return "recogniser busy";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: return "no microphone permission";
            case 10: return "too many requests";
            case 11: return "server disconnected";
            case 12: return "language not supported";
            case 13: return "language not available";
            default: return "code " + error;
        }
    }

    @PluginMethod
    public void listenContinuous(PluginCall call) {
        if (getPermissionState("microphone") != com.getcapacitor.PermissionState.GRANTED) {
            pendingPermission = call;
            requestPermissionForAlias("microphone", call, "continuousPermissionResult");
            return;
        }
        startContinuous(call);
    }

    @PermissionCallback
    private void continuousPermissionResult(PluginCall call) {
        if (call != pendingPermission || backgrounded) {
            call.reject("Listening was interrupted.", "INTERRUPTED");
            return;
        }
        pendingPermission = null;
        if (getPermissionState("microphone") == com.getcapacitor.PermissionState.GRANTED) startContinuous(call);
        else call.reject("Microphone permission is required for voice search.", refusalCode());
    }

    /** PERMISSION: Android will ask again next time. PERMISSION_BLOCKED: only the phone's settings can allow it now. */
    private String refusalCode() {
        try {
            boolean canAskAgain = androidx.core.app.ActivityCompat.shouldShowRequestPermissionRationale(
                getActivity(), Manifest.permission.RECORD_AUDIO);
            return canAskAgain ? "PERMISSION" : "PERMISSION_BLOCKED";
        } catch (RuntimeException error) { return "PERMISSION"; }
    }

    /** Opens this app's page in the phone's settings, where the microphone can be allowed. */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            Intent intent = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                android.net.Uri.fromParts("package", getContext().getPackageName(), null));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (RuntimeException error) { call.reject("The phone's settings could not be opened."); }
    }

    @PluginMethod
    public void stopContinuous(PluginCall call) {
        pendingPermission = null;
        mainHandler.post(() -> {
            if (continuousCall != null && !continuousClosing) logEvent("stop-asked");
            closeContinuous();
        });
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
            if (backgrounded || getActivity() == null || getActivity().isFinishing()) {
                call.reject("Listening was interrupted.", "INTERRUPTED");
                return;
            }
            if (continuousCall != null) finishContinuous("Another listening session replaced this one.", "REPLACED");
            continuousSession += 1;
            final int session = continuousSession;
            continuousCall = call;
            continuousSegments.clear();
            continuousPartial = new ArrayList<>();
            continuousClosing = false;
            continuousRestarts = 0;
            continuousLastError = "";
            continuousLastCode = "FAILED";
            continuousStartedAt = System.currentTimeMillis();
            continuousPeakLevel = -100f;
            continuousLevelSentAt = 0;
            continuousDeadline = continuousStartedAt + duration;
            logEvent("start", recogniserName(), (int) duration, null);
            if (call.getBoolean("silenceBeep", false)) silenceBeep();
            continuousIntent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            continuousIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            continuousIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
            continuousIntent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5);
            continuousIntent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            continuousIntent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
            try {
                continuousRecognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
                continuousRecognizer.setRecognitionListener(listenerFor(session));
                logEvent("listen-start");
                continuousRecognizer.startListening(continuousIntent);
            } catch (RuntimeException error) {
                finishContinuous("The speech recogniser could not start.", "FAILED");
                return;
            }
            mainHandler.postDelayed(() -> {
                if (session != continuousSession) return;
                if (continuousCall != null && !continuousClosing) logEvent("time-up");
                closeContinuous();
            }, duration);
        });
    }

    /** Asks the recogniser for what it has so far, then ends the session shortly after. */
    private void closeContinuous() {
        if (continuousCall == null || continuousClosing) return;
        continuousClosing = true;
        try { if (continuousRecognizer != null) continuousRecognizer.stopListening(); } catch (RuntimeException ignored) { }
        final int session = continuousSession;
        mainHandler.postDelayed(() -> { if (session == continuousSession) finishContinuous(null, null); }, 1500);
    }

    private void restartOrFinish() {
        if (continuousCall == null) return;
        boolean timeLeft = System.currentTimeMillis() < continuousDeadline - 1200;
        if (continuousClosing || !timeLeft || continuousRestarts >= 40) { finishContinuous(null, null); return; }
        continuousRestarts += 1;
        final int session = continuousSession;
        mainHandler.postDelayed(() -> {
            if (session != continuousSession) return;
            if (continuousCall == null || continuousClosing || continuousRecognizer == null) return;
            try { logEvent("listen-start"); continuousRecognizer.startListening(continuousIntent); }
            catch (RuntimeException error) { finishContinuous(null, null); }
        }, 120);
    }

    private void finishContinuous(String failure, String code) {
        PluginCall call = continuousCall;
        if (call == null) return;
        logEvent("finished", failure, Math.round(continuousPeakLevel), null);
        // A moment's delay, so the recogniser's closing beep (if it has one) is silenced too.
        beepHandler.removeCallbacksAndMessages(null);
        beepHandler.postDelayed(this::restoreBeep, 400);
        continuousCall = null;
        continuousSession += 1; // anything still on its way from this listen is now out of date
        mainHandler.removeCallbacksAndMessages(null);
        try { if (continuousRecognizer != null) { continuousRecognizer.cancel(); continuousRecognizer.destroy(); } }
        catch (RuntimeException ignored) { }
        continuousRecognizer = null;
        if (!continuousPartial.isEmpty()) continuousSegments.add(continuousPartial);
        continuousPartial = new ArrayList<>();
        if (continuousSegments.isEmpty()) {
            // NO_MATCH: it listened and recognised nothing. FAILED: the recogniser itself did not work.
            if (failure != null) call.reject(failure, code == null ? "FAILED" : code);
            else if (!continuousLastError.isEmpty()) call.reject(continuousLastError, continuousLastCode);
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

    private RecognitionListener listenerFor(final int session) { return new RecognitionListener() {
        private boolean stale() { return session != continuousSession || continuousCall == null; }
        @Override public void onResults(Bundle results) {
            if (stale()) return;
            ArrayList<String> heard = spoken(results);
            if (heard.isEmpty()) heard = continuousPartial;
            logEvent("results", heard.isEmpty() ? "" : heard.get(0), null, heard);
            if (!heard.isEmpty()) continuousSegments.add(heard);
            continuousPartial = new ArrayList<>();
            restartOrFinish();
        }
        @Override public void onPartialResults(Bundle partialResults) {
            if (stale()) return;
            ArrayList<String> heard = spoken(partialResults);
            if (!heard.isEmpty()) {
                if (continuousPartial.isEmpty() || !heard.get(0).equals(continuousPartial.get(0)))
                    logEvent("partial", heard.get(0), null, heard);
                continuousPartial = heard;
            }
        }
        @Override public void onError(int error) {
            if (stale()) return;
            logEvent("error", errorName(error), error, continuousPartial.isEmpty() ? null : continuousPartial);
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
                    continuousLastCode = "PERMISSION_BLOCKED";
                    break;
                case SpeechRecognizer.ERROR_NETWORK:
                case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                    continuousLastError = "The phone's Punjabi recogniser needs an internet connection or the Punjabi language pack.";
                    continuousLastCode = "OFFLINE";
                    break;
                case SpeechRecognizer.ERROR_SERVER:
                case 11: // ERROR_SERVER_DISCONNECTED
                    continuousLastError = "The phone's speech service did not answer.";
                    continuousLastCode = "SERVICE";
                    break;
                case SpeechRecognizer.ERROR_AUDIO:
                    continuousLastError = "The microphone is in use by something else.";
                    continuousLastCode = "INTERRUPTED";
                    break;
                case 12: // ERROR_LANGUAGE_NOT_SUPPORTED
                case 13: // ERROR_LANGUAGE_UNAVAILABLE
                    continuousLastError = "Punjabi speech recognition is not installed on this phone.";
                    continuousLastCode = "LANGUAGE";
                    break;
                default:
                    continuousLastError = "The speech recogniser stopped (code " + error + ").";
                    continuousLastCode = "SERVICE";
            }
            finishContinuous(null, null);
        }
        @Override public void onReadyForSpeech(Bundle params) { if (!stale()) logEvent("ready"); }
        @Override public void onBeginningOfSpeech() { if (!stale()) logEvent("sound-began"); }
        @Override public void onRmsChanged(float rmsdB) {
            if (stale()) return;
            if (rmsdB > continuousPeakLevel) continuousPeakLevel = rmsdB;
            long now = System.currentTimeMillis();
            if (now - continuousLevelSentAt >= 500) {
                continuousLevelSentAt = now;
                logEvent("level", null, Math.round(rmsdB), null);
            }
        }
        @Override public void onBufferReceived(byte[] buffer) { }
        @Override public void onEndOfSpeech() { if (!stale()) logEvent("sound-ended"); }
        @Override public void onEvent(int eventType, Bundle params) { }
    }; }

    @Override
    protected void handleOnStop() {
        backgrounded = true;
        pendingPermission = null;
        // The app is no longer on screen: nothing may go on listening out of sight.
        finishContinuous("Listening was interrupted.", "INTERRUPTED");
        super.handleOnStop();
    }

    @Override
    protected void handleOnDestroy() {
        finishContinuous("Listening was interrupted.", "INTERRUPTED");
        mainHandler.removeCallbacksAndMessages(null);
        beepHandler.removeCallbacksAndMessages(null);
        restoreBeep();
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
