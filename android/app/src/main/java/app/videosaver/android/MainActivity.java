package app.videosaver.android;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.videosaver.engine.VideoEnginePlugin;
import com.videosaver.engine.VideoFilesPlugin;
import com.videosaver.engine.VideoSharePlugin;
import com.videosaver.engine.VideoUpdatePlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Local plugins from mobile/ must be registered before the bridge starts.
        registerPlugin(VideoEnginePlugin.class);
        registerPlugin(VideoFilesPlugin.class);
        registerPlugin(VideoSharePlugin.class);
        registerPlugin(VideoUpdatePlugin.class);
        // Made anew by Android (which had closed it in the background): the link shared then was handled, and is not loaded again.
        if (savedInstanceState != null) setIntent(new Intent(this, MainActivity.class));
        super.onCreate(savedInstanceState);
    }
}
