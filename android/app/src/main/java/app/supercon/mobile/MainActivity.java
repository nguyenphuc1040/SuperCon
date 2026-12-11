package app.supercon.mobile;

import android.app.*;
import android.os.*;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.text.InputType;
import android.view.*;
import android.view.inputmethod.InputMethodManager;
import android.widget.*;
import okhttp3.*;
import org.json.*;
import org.webrtc.*;
import java.io.IOException;
import java.net.URI;
import java.util.Locale;

public final class MainActivity extends Activity implements RemoteSession.Listener {
    int BG,PANEL,FG,MUTED,LIME,ONLINE;
    DeviceRepository repository; PairingVault vault; JSONArray knownPeers=new JSONArray();
    EditText searchField; boolean freshDevices,destroyed; int discoveryRound; long lastRefreshAt;
    LinearLayout root;
    EditText hostField,codeField,textInput;
    TextView message,metrics;
    LinearLayout devices;
    SurfaceViewRenderer renderer;
    FrameLayout videoBox;
    EglBase egl;
    RemoteSession session;
    String base="",pairingCode="",lastStatus="",lastStats="";
    boolean inSession,dragLocked,fullVideo;
    int profile=0;
    float zoom=1,panX,panY;
    final Handler main=new Handler(Looper.getMainLooper());
    final OkHttpClient http=new OkHttpClient.Builder().callTimeout(java.time.Duration.ofSeconds(12)).build();
    final int[][] profiles={{1280,60,6000},{1920,60,12000},{1920,60,20000},{1280,30,3000}};
    final String[] profileNames={"720p · 60 fps · 6 Mbps","1080p · 60 fps · 12 Mbps","1080p · 60 fps · 20 Mbps","720p · 30 fps · 3 Mbps"};

    @Override public void onCreate(Bundle saved){
        String theme=getPreferences(0).getString("theme","light");boolean dark=theme.equals("dark")||(theme.equals("system")&&(getResources().getConfiguration().uiMode&Configuration.UI_MODE_NIGHT_MASK)==Configuration.UI_MODE_NIGHT_YES);
        setTheme(dark?R.style.AppThemeDark:R.style.AppTheme);super.onCreate(saved);
        BG=dark?0xff292825:0xfffaf9f5;PANEL=dark?0xff32312d:0xfff0eee6;FG=dark?0xffeeeae1:0xff302e29;MUTED=dark?0xffa5a195:0xff77746c;LIME=dark?0xffd38a69:0xffb7674b;ONLINE=dark?0xffa2b393:0xff61785b;
        getWindow().setStatusBarColor(BG);getWindow().setNavigationBarColor(BG);getWindow().getDecorView().setSystemUiVisibility(dark?0:View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(this).setEnableInternalTracer(false).createInitializationOptions());egl=EglBase.create();
        repository=new DeviceRepository(this);vault=new PairingVault(this);String legacy=getPreferences(0).getString("host","");if(repository.source().isEmpty()&&!legacy.isEmpty())try{repository.source(legacy);}catch(Exception ignored){}
        applyProvisioning(getIntent());showHome();
    }
    int dp(float n){return Math.round(n*getResources().getDisplayMetrics().density);}
    GradientDrawable shape(int color){GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(12));return d;}
    LinearLayout column(){LinearLayout l=new LinearLayout(this);l.setOrientation(LinearLayout.VERTICAL);return l;}
    LinearLayout row(){LinearLayout l=new LinearLayout(this);l.setGravity(Gravity.CENTER_VERTICAL);return l;}
    TextView label(String s,int size,int color){TextView t=new TextView(this);t.setText(s);t.setTextSize(size);t.setTextColor(color);t.setPadding(dp(4),dp(6),dp(4),dp(6));return t;}
    Button button(String s,Runnable click){Button b=new Button(this);b.setText(s);b.setAllCaps(false);b.setTextSize(14);b.setTextColor(FG);b.setMinHeight(dp(48));b.setMinimumWidth(dp(48));b.setPadding(dp(10),dp(4),dp(10),dp(4));b.setBackground(shape(PANEL));b.setOnClickListener(v->{v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);click.run();});return b;}
    void add(LinearLayout parent,View child){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.setMargins(0,dp(4),0,dp(4));parent.addView(child,p);}
    void cell(LinearLayout parent,View child){LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);p.setMargins(dp(3),dp(3),dp(3),dp(3));parent.addView(child,p);}
    EditText field(String hint,boolean password){EditText e=new EditText(this);e.setTextColor(FG);e.setTextSize(16);e.setHintTextColor(MUTED);e.setHint(hint);e.setSingleLine(true);e.setMinHeight(dp(52));e.setPadding(dp(14),dp(8),dp(14),dp(8));e.setBackground(shape(PANEL));e.setInputType(password?InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD:InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);return e;}
    void root(){root=column();root.setBackgroundColor(BG);root.setPadding(dp(12),dp(8),dp(12),dp(8));root.setOnApplyWindowInsetsListener((v,i)->{if(Build.VERSION.SDK_INT>=30){android.graphics.Insets s=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());v.setPadding(dp(12)+s.left,dp(6)+s.top,dp(12)+s.right,dp(6)+s.bottom);}return i;});setContentView(root);}

    static String normalize(String input){
        String s=input.trim();if(!s.startsWith("http://"))s="http://"+s;
        URI uri=URI.create(s);String host=uri.getHost();if(host==null||uri.getRawUserInfo()!=null||uri.getRawQuery()!=null||uri.getRawFragment()!=null||!uri.getScheme().equals("http"))throw new IllegalArgumentException("Địa chỉ chưa hợp lệ");
        boolean allowed=host.toLowerCase(Locale.ROOT).endsWith(".ts.net");
        String[] oct=host.split("\\.");if(oct.length==4)try{int a=Integer.parseInt(oct[0]),b=Integer.parseInt(oct[1]),c=Integer.parseInt(oct[2]),d=Integer.parseInt(oct[3]);allowed=a==100&&b>=64&&b<=127&&c>=0&&c<256&&d>=0&&d<256;}catch(NumberFormatException ignored){}
        if(!allowed||(uri.getPort()!=-1&&uri.getPort()!=9876))throw new IllegalArgumentException("Chỉ dùng IPv4 Tailscale 100.64–100.127.x.x hoặc tên .ts.net, cổng 9876");return "http://"+host+":9876";
    }
    void showHome(){
        inSession=false;fullVideo=false;getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        knownPeers=repository.cached();freshDevices=false;HomeScreen.render(this);renderDevices();refreshDiscovery();
    }
    void renderDevices(){
        if(inSession||devices==null)return;devices.removeAllViews();
        String query=searchField==null?"":searchField.getText().toString().toLowerCase(Locale.ROOT);int count=0;
        for(int i=0;i<knownPeers.length();i++){JSONObject p=knownPeers.optJSONObject(i);if(p==null)continue;if(!(p.optString("name")+" "+p.optString("ip")).toLowerCase(Locale.ROOT).contains(query))continue;HomeScreen.addPeer(this,p,freshDevices);count++;}
        if(count==0){TextView empty=label(query.isEmpty()?"Chưa có máy tính. Bấm ＋ để thêm nguồn danh sách.":"Không tìm thấy máy phù hợp.",14,MUTED);empty.setPadding(dp(12),dp(30),dp(12),dp(30));add(devices,empty);}
    }
    void refreshDiscovery(){
        if(inSession||destroyed)return;lastRefreshAt=SystemClock.elapsedRealtime();final int round=++discoveryRound;
        status("Đang cập nhật thiết bị từ Tailscale…");
        repository.refresh((peers,fresh,text)->runOnUiThread(()->{if(destroyed||inSession||round!=discoveryRound)return;knownPeers=peers;freshDevices=fresh;renderDevices();status(text);}));
    }
    void showSourceDialog(){
        EditText input=field("100.x.x.x hoặc máy.ts.net",false);input.setText(repository.source().replace("http://","").replace(":9876",""));
        LinearLayout content=column();content.setPadding(dp(22),dp(4),dp(22),dp(4));add(content,label("Chọn một máy Windows đang mở SuperCon để tự tải danh sách Tailscale. Chỉ cần cấu hình một lần.",14,MUTED));add(content,input);
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Thêm máy tính").setView(content).setPositiveButton("Lưu",null).setNegativeButton("Huỷ",null).create();
        dialog.setOnShowListener(v->dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(button->{try{repository.source(input.getText().toString());dialog.dismiss();refreshDiscovery();}catch(Exception e){input.setError(e.getMessage());}}));dialog.show();
    }
    void showAppSettings(){
        new AlertDialog.Builder(this).setTitle("SuperCon").setItems(new String[]{"Giao diện sáng / tối","Nguồn danh sách máy","Làm mới thiết bị"},(dialog,index)->{
            if(index==0){String current=getPreferences(0).getString("theme","light");new AlertDialog.Builder(this).setTitle("Giao diện").setSingleChoiceItems(new String[]{"Sáng","Tối","Theo hệ thống"},current.equals("dark")?1:current.equals("system")?2:0,(d,which)->{getPreferences(0).edit().putString("theme",new String[]{"light","dark","system"}[which]).apply();d.dismiss();recreate();}).setNegativeButton("Đóng",null).show();}
            else if(index==1)showSourceDialog();else refreshDiscovery();
        }).show();
    }
    void selectPeer(JSONObject peer){
        try{base=normalize(peer.optString("ip"));}catch(Exception e){status(e.getMessage());return;}
        pairingCode=vault.read(base);if(pairingCode.isEmpty())showPairDialog(peer.optString("name"),"");else verifyPairing(peer.optString("name"),pairingCode);
    }
    void showPairDialog(String name,String problem){
        final String server=base;EditText code=field("Mã ghép nối",true);code.setSaveEnabled(false);code.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        LinearLayout content=column();content.setPadding(dp(22),0,dp(22),0);add(content,label(problem.isEmpty()?"Nhập mã trong Cài đặt → Chia sẻ máy này trên "+name+". App sẽ ghi nhớ máy này an toàn.":problem,14,MUTED));add(content,code);
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Ghép nối "+name).setView(content).setPositiveButton("Kết nối",null).setNegativeButton("Huỷ",null).create();
        dialog.setOnShowListener(v->dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(button->{String secret=code.getText().toString().trim();if(secret.isEmpty()){code.setError("Nhập mã ghép nối");return;}if(!base.equals(server)){dialog.dismiss();return;}dialog.dismiss();verifyPairing(name,secret);}));dialog.show();
    }
    void verifyPairing(String name,String secret){
        final String server=base;status("Đang ghép nối "+name+"…");
        Request request=new Request.Builder().url(server+"/api/check").header("Authorization","Bearer "+secret).post(RequestBody.create(new byte[0],null)).build();
        http.newCall(request).enqueue(new Callback(){
            public void onFailure(Call call,IOException e){status("Không mở được máy. Kiểm tra Tailscale và SuperCon trên máy đích.");}
            public void onResponse(Call call,Response response){try(Response r=response){int result=r.code();runOnUiThread(()->{
                if(destroyed||inSession||!base.equals(server))return;
                if(result==401){vault.forget(server);pairingCode="";showPairDialog(name,"Mã chưa đúng hoặc máy tính đã đổi mã. Nhập mã hiện tại trên máy tính.");return;}
                if(!r.isSuccessful()){status("Máy chủ trả lỗi "+result);return;}
                try{vault.save(server,secret);pairingCode=secret;begin();}catch(Exception e){status("Không lưu được ghép nối an toàn: "+e.getMessage());}
            });}}
        });
    }
    void applyProvisioning(android.content.Intent intent){
        if(intent==null)return;String source=intent.getStringExtra("discovery_url");if(source==null)return;
        try{repository.source(source);String seed=intent.getStringExtra("discovery_peers");if(seed!=null)repository.seed(seed);}catch(Exception ignored){}
    }

    void begin(){
        if(session!=null)session.close();inSession=true;dragLocked=false;zoom=1;panX=panY=0;
        if(renderer==null){renderer=new SurfaceViewRenderer(this);renderer.init(egl.getEglBaseContext(),new RendererCommon.RendererEvents(){public void onFirstFrameRendered(){}public void onFrameResolutionChanged(int w,int h,int rotation){videoAspect=rotation%180==0?(float)w/h:(float)h/w;}});renderer.setEnableHardwareScaler(true);renderer.setScalingType(RendererCommon.ScalingType.SCALE_ASPECT_FIT);}
        buildSessionLayout();getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        int[] p=profiles[profile];session=new RemoteSession(base,pairingCode,p[0],p[1],p[2],egl.getEglBaseContext(),renderer,this);session.open();
    }
    void buildSessionLayout(){
        if(renderer.getParent() instanceof android.view.ViewGroup)((android.view.ViewGroup)renderer.getParent()).removeView(renderer);
        root();boolean landscape=getResources().getConfiguration().orientation==Configuration.ORIENTATION_LANDSCAPE;
        LinearLayout top=row();cell(top,button("← Máy",this::leave));cell(top,button("Chất lượng",this::chooseProfile));cell(top,button(fullVideo?"Hiện bàn rê":"Toàn màn",()->{release();fullVideo=!fullVideo;buildSessionLayout();}));add(root,top);
        metrics=label(lastStats.isEmpty()?lastStatus:lastStats,12,LIME);add(root,metrics);
        LinearLayout workspace=new LinearLayout(this);workspace.setOrientation(landscape?LinearLayout.HORIZONTAL:LinearLayout.VERTICAL);root.addView(workspace,new LinearLayout.LayoutParams(-1,0,1));
        videoBox=new FrameLayout(this);videoBox.setBackgroundColor(Color.BLACK);videoBox.setClipChildren(true);videoBox.addView(renderer,new FrameLayout.LayoutParams(-1,-1));
        if(landscape||fullVideo)workspace.addView(videoBox,new LinearLayout.LayoutParams(0,-1,landscape&&!fullVideo?2f:1f));else workspace.addView(videoBox,new LinearLayout.LayoutParams(-1,dp(210)));
        if(fullVideo&&!landscape){LinearLayout.LayoutParams vp=new LinearLayout.LayoutParams(-1,0,1);videoBox.setLayoutParams(vp);}
        setupVideoGestures();
        if(!fullVideo){
            LinearLayout controls=column();ScrollView controlScroll=new ScrollView(this);controlScroll.setFillViewport(true);controlScroll.addView(controls);
            if(landscape)workspace.addView(controlScroll,new LinearLayout.LayoutParams(0,-1,1));else workspace.addView(controlScroll,new LinearLayout.LayoutParams(-1,0,1));
            LinearLayout zoomRow=row();cell(zoomRow,button("−",()->setZoom(zoom-.25f)));cell(zoomRow,button("Vừa màn",()->{panX=panY=0;setZoom(1);}));cell(zoomRow,button("+",()->setZoom(zoom+.25f)));add(controls,zoomRow);
            TextView pad=label("BÀN RÊ\nChạm để nhấp · Hai ngón cuộn\nGiữ rồi rê để kéo",13,MUTED);pad.setGravity(Gravity.CENTER);pad.setBackground(shape(PANEL));pad.setContentDescription("Bàn rê chuột từ xa");controls.addView(pad,new LinearLayout.LayoutParams(-1,dp(landscape?120:145)));setupPad(pad);
            LinearLayout mouse=row();cell(mouse,button("Trái",()->click("left")));cell(mouse,button("Phải",()->click("right")));Button lock=button(dragLocked?"Thả kéo":"Giữ kéo",()->{});lock.setOnClickListener(v->{dragLocked=!dragLocked;send(RemoteSession.json("type","button","button","left","up",!dragLocked));lock.setText(dragLocked?"Thả kéo":"Giữ kéo");lock.setTextColor(dragLocked?LIME:FG);});cell(mouse,lock);add(controls,mouse);
            HorizontalScrollView shortcuts=new HorizontalScrollView(this);LinearLayout keys=row();for(int[] k:new int[][]{{27,0},{9,0},{13,0},{8,0},{37,0},{38,0},{40,0},{39,0}}){String name=k[0]==27?"Esc":k[0]==9?"Tab":k[0]==13?"Enter":k[0]==8?"⌫":k[0]==37?"←":k[0]==38?"↑":k[0]==40?"↓":"→";keys.addView(button(name,()->chord(k[0])));}keys.addView(button("Ctrl C",()->chord(17,67)));keys.addView(button("Ctrl V",()->chord(17,86)));keys.addView(button("Alt Tab",()->chord(18,9)));keys.addView(button("Win",()->chord(91)));shortcuts.addView(keys);add(controls,shortcuts);
            LinearLayout textRow=row();textInput=field("Nhập tiếng Việt…",false);textInput.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);textInput.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(512)});textInput.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_SEND);textRow.addView(textInput,new LinearLayout.LayoutParams(0,-2,1));textRow.addView(button("Gửi",this::sendText));textInput.setOnEditorActionListener((v,id,event)->{if(id==android.view.inputmethod.EditorInfo.IME_ACTION_SEND){sendText();return true;}return false;});add(controls,textRow);
            add(controls,label("Ảnh: chạm để nhấp, chụm hai ngón để zoom; rê ảnh đã zoom để di chuyển vùng nhìn. Bàn rê điều khiển chuột độc lập với vùng nhìn.",11,MUTED));
        }
        videoBox.post(()->setZoom(zoom));
    }
    void chooseProfile(){new AlertDialog.Builder(this).setTitle("Video phần cứng").setSingleChoiceItems(profileNames,profile,(d,which)->{profile=which;d.dismiss();release();begin();}).setNegativeButton("Đóng",null).show();}
    void sendText(){String s=textInput.getText().toString();if(!s.isEmpty()){send(RemoteSession.json("type","text","text",s));textInput.setText("");}}
    void send(JSONObject v){if(session!=null)session.send(v);}
    void click(String b){send(RemoteSession.json("type","button","button",b,"up",false));send(RemoteSession.json("type","button","button",b,"up",true));}
    void chord(int... keys){for(int key:keys)send(RemoteSession.json("type","key","vk",key,"up",false));for(int i=keys.length-1;i>=0;i--)send(RemoteSession.json("type","key","vk",keys[i],"up",true));}
    void release(){dragLocked=false;if(session!=null)session.release();}
    void leave(){release();if(session!=null){session.close();session=null;}if(renderer!=null){renderer.release();renderer=null;}showHome();}
    void setZoom(float z){zoom=Math.max(1,Math.min(4,z));float maxX=videoBox.getWidth()*(zoom-1)/2,maxY=videoBox.getHeight()*(zoom-1)/2;panX=Math.max(-maxX,Math.min(maxX,panX));panY=Math.max(-maxY,Math.min(maxY,panY));renderer.setScaleX(zoom);renderer.setScaleY(zoom);renderer.setTranslationX(panX);renderer.setTranslationY(panY);}

    void setupPad(View pad){
        final float[] last={0,0},origin={0,0};final boolean[] moved={false},multi={false},holding={false};final Runnable longPress=()->{if(!moved[0]&&!multi[0]){send(RemoteSession.json("type","button","button","left","up",false));holding[0]=true;pad.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);}};
        pad.setOnTouchListener((v,e)->{v.getParent().requestDisallowInterceptTouchEvent(true);int action=e.getActionMasked();if(action==MotionEvent.ACTION_DOWN){last[0]=origin[0]=e.getX();last[1]=origin[1]=e.getY();moved[0]=multi[0]=holding[0]=false;main.postDelayed(longPress,450);}else if(action==MotionEvent.ACTION_POINTER_DOWN){multi[0]=true;main.removeCallbacks(longPress);last[1]=e.getY();}else if(action==MotionEvent.ACTION_MOVE){float dx=e.getX()-last[0],dy=e.getY()-last[1];if(Math.hypot(e.getX()-origin[0],e.getY()-origin[1])>dp(5)){moved[0]=true;main.removeCallbacks(longPress);}if(e.getPointerCount()>1)send(RemoteSession.json("type","scroll","delta",Math.round(-dy/getResources().getDisplayMetrics().density*7)));else if(!multi[0])send(RemoteSession.json("type","relative","dx",dx/getResources().getDisplayMetrics().density*1.6,"dy",dy/getResources().getDisplayMetrics().density*1.6));last[0]=e.getX();last[1]=e.getY();}else if(action==MotionEvent.ACTION_UP||action==MotionEvent.ACTION_CANCEL){main.removeCallbacks(longPress);if(holding[0])send(RemoteSession.json("type","button","button","left","up",true));else if(!moved[0]&&!multi[0]&&action==MotionEvent.ACTION_UP)click("left");v.getParent().requestDisallowInterceptTouchEvent(false);}return true;});
    }
    void setupVideoGestures(){
        final float[] last={0,0};final boolean[] moved={false},multi={false};
        ScaleGestureDetector scale=new ScaleGestureDetector(this,new ScaleGestureDetector.SimpleOnScaleGestureListener(){public boolean onScale(ScaleGestureDetector d){setZoom(zoom*d.getScaleFactor());return true;}});
        videoBox.setOnTouchListener((v,e)->{scale.onTouchEvent(e);int a=e.getActionMasked();if(a==MotionEvent.ACTION_DOWN){last[0]=e.getX();last[1]=e.getY();moved[0]=multi[0]=false;}if(e.getPointerCount()>1)multi[0]=true;if(a==MotionEvent.ACTION_MOVE&&!multi[0]&&zoom>1){float dx=e.getX()-last[0],dy=e.getY()-last[1];if(Math.hypot(dx,dy)>dp(2))moved[0]=true;panX+=dx;panY+=dy;setZoom(zoom);last[0]=e.getX();last[1]=e.getY();}if(a==MotionEvent.ACTION_UP&&!moved[0]&&!multi[0]){
            // Compensate for zoom, pan and letterboxing before mapping to desktop pixels.
            float x=(e.getX()-videoBox.getWidth()/2f-panX)/zoom+videoBox.getWidth()/2f,y=(e.getY()-videoBox.getHeight()/2f-panY)/zoom+videoBox.getHeight()/2f;
            float ratio=videoAspect;float w=videoBox.getWidth(),h=w/ratio;if(h>videoBox.getHeight()){h=videoBox.getHeight();w=h*ratio;}float nx=(x-(videoBox.getWidth()-w)/2)/w,ny=(y-(videoBox.getHeight()-h)/2)/h;
            if(nx>=0&&nx<=1&&ny>=0&&ny<=1){send(RemoteSession.json("type","button","button","left","up",false,"x",nx,"y",ny));send(RemoteSession.json("type","button","button","left","up",true,"x",nx,"y",ny));}
        }return true;});
    }
    volatile float videoAspect=16f/9f;
    @Override public void status(String text){lastStatus=text;runOnUiThread(()->{if(inSession&&metrics!=null)metrics.setText(text);else if(message!=null)message.setText(text);});}
    @Override public void stats(String text){lastStats=text;runOnUiThread(()->{if(inSession&&metrics!=null)metrics.setText(text);});}
    @Override public void fatal(String text){runOnUiThread(()->{if(!inSession)return;release();if(session!=null){session.close();session=null;}status(text);new AlertDialog.Builder(this).setTitle("Phiên điều khiển đã dừng").setMessage(text).setPositiveButton("Kết nối lại",(d,w)->begin()).setNegativeButton("Danh sách máy",(d,w)->leave()).show();});}
    @Override public void onConfigurationChanged(Configuration config){super.onConfigurationChanged(config);if(inSession){release();panX=panY=0;zoom=1;buildSessionLayout();}}
    @Override public void onWindowFocusChanged(boolean focus){super.onWindowFocusChanged(focus);if(!focus)release();}
    @Override protected void onStop(){super.onStop();if(inSession&&session!=null){release();session.close();session=null;status("Đã tạm dừng khi rời ứng dụng. Chọn Chất lượng để kết nối lại.");}}
    @Override protected void onPause(){super.onPause();if(inSession&&session!=null){RemoteSession old=session;session=null;dragLocked=false;old.close();status("Đã tạm dừng khi rời ứng dụng. Chọn Chất lượng để kết nối lại.");}}
    @Override public void onBackPressed(){if(inSession)leave();else super.onBackPressed();}
    @Override protected void onDestroy(){destroyed=true;repository.close();release();if(session!=null)session.close();if(renderer!=null)renderer.release();egl.release();http.dispatcher().executorService().shutdown();super.onDestroy();}
    @Override protected void onResume(){super.onResume();if(repository!=null&&!inSession&&SystemClock.elapsedRealtime()-lastRefreshAt>15000)refreshDiscovery();}
    @Override protected void onNewIntent(android.content.Intent intent){super.onNewIntent(intent);setIntent(intent);applyProvisioning(intent);if(!inSession)showHome();}
}
