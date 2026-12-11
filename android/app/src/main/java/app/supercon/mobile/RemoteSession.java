package app.supercon.mobile;

import android.os.Handler;
import android.os.Looper;
import org.json.JSONObject;
import org.webrtc.*;
import okhttp3.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.TimeUnit;

/** Native Android WebRTC receiver. No camera, microphone, public STUN or browser wrapper. */
final class RemoteSession implements AutoCloseable {
    interface Listener { void status(String text); void fatal(String text); void stats(String text); }
    final Listener listener;
    final EglBase.Context egl;
    final VideoSink sink;
    final Handler handler=new Handler(Looper.getMainLooper());
    final OkHttpClient http=new OkHttpClient.Builder().connectTimeout(10,TimeUnit.SECONDS).readTimeout(0,TimeUnit.SECONDS).pingInterval(5,TimeUnit.SECONDS).build();
    PeerConnectionFactory factory;
    PeerConnection pc;
    WebSocket socket;
    DataChannel pointer,control;
    VideoTrack track;
    volatile boolean closed;
    boolean sentOffer;
    final String base,token;
    final int width,fps,bitrate;
    long previousFrames,previousBytes,previousTime;
    String encoder="H.264";

    RemoteSession(String base,String token,int width,int fps,int bitrate,EglBase.Context egl,VideoSink sink,Listener listener){this.base=base;this.token=token;this.width=width;this.fps=fps;this.bitrate=bitrate;this.egl=egl;this.sink=sink;this.listener=listener;}
    static JSONObject json(Object... pairs){JSONObject v=new JSONObject();try{for(int i=0;i<pairs.length;i+=2)v.put((String)pairs[i],pairs[i+1]);}catch(Exception e){throw new IllegalArgumentException(e);}return v;}
    void open(){
        listener.status("Đang ghép nối qua Tailscale…");
        socket=http.newWebSocket(new Request.Builder().url(base.replace("http://","ws://")+"/ws").build(),new WebSocketListener(){
            @Override public void onOpen(WebSocket ws,Response response){ws.send(json("token",token,"transport","webrtc").toString());}
            @Override public void onMessage(WebSocket ws,String text){if(closed)return;try{
                JSONObject v=new JSONObject(text);
                if(v.has("error")){fail(v.getString("error"));return;}
                if(v.optBoolean("revoked")){fail("Chủ máy đã ngắt phiên. Nhập mã ghép nối mới.");return;}
                if(v.has("videoError")){fail(v.getString("videoError"));return;}
                if(v.optBoolean("ready"))createPeer();
                if(v.has("answer")){JSONObject answer=v.getJSONObject("answer");synchronized(RemoteSession.this){if(pc!=null)pc.setRemoteDescription(sdpObserver(),new SessionDescription(SessionDescription.Type.ANSWER,answer.getString("sdp")));}}
                if(v.optBoolean("videoStarted")){encoder=v.optString("encoder","H.264");listener.status(encoder+" · mục tiêu "+fps+" fps");}
            }catch(Exception e){fail("Không xử lý được phiên: "+e.getMessage());}}
            @Override public void onFailure(WebSocket ws,Throwable e,Response response){if(!closed)fail("Không kết nối được. Kiểm tra Tailscale và SuperCon trên máy đích. "+e.getMessage());}
            @Override public void onClosed(WebSocket ws,int code,String reason){if(!closed)fail("Phiên đã đóng. Bấm Kết nối lại để tiếp tục.");}
        });
    }
    synchronized void createPeer(){
        if(closed||pc!=null)return;
        boolean emulator=android.os.Build.HARDWARE.contains("ranchu")||android.os.Build.HARDWARE.contains("goldfish");
        VideoDecoderFactory decoder=emulator?new PlatformSoftwareVideoDecoderFactory(egl):new DefaultVideoDecoderFactory(egl);
        factory=PeerConnectionFactory.builder().setVideoDecoderFactory(decoder).setVideoEncoderFactory(new DefaultVideoEncoderFactory(egl,true,true)).createPeerConnectionFactory();
        PeerConnection.RTCConfiguration config=new PeerConnection.RTCConfiguration(Collections.emptyList());
        config.sdpSemantics=PeerConnection.SdpSemantics.UNIFIED_PLAN;
        config.tcpCandidatePolicy=PeerConnection.TcpCandidatePolicy.DISABLED;
        pc=factory.createPeerConnection(config,new PeerConnection.Observer(){
            public void onSignalingChange(PeerConnection.SignalingState state){}
            public void onIceConnectionChange(PeerConnection.IceConnectionState state){if(state==PeerConnection.IceConnectionState.FAILED)fail("WebRTC chưa thông. Kiểm tra UDP 9877–9897 trong Tailscale ACL và Windows Firewall.");}
            public void onIceConnectionReceivingChange(boolean receiving){}
            public void onIceGatheringChange(PeerConnection.IceGatheringState state){if(state==PeerConnection.IceGatheringState.COMPLETE)sendOffer();}
            public void onIceCandidate(IceCandidate candidate){}
            public void onIceCandidatesRemoved(IceCandidate[] candidates){}
            public void onAddStream(MediaStream stream){}
            public void onRemoveStream(MediaStream stream){}
            public void onDataChannel(DataChannel channel){}
            public void onRenegotiationNeeded(){}
            public void onAddTrack(RtpReceiver receiver,MediaStream[] streams){attach(receiver.track());}
            public void onTrack(RtpTransceiver transceiver){attach(transceiver.getReceiver().track());}
            public void onConnectionChange(PeerConnection.PeerConnectionState state){if(state==PeerConnection.PeerConnectionState.CONNECTED){listener.status("Đã kết nối · video mã hóa SRTP");handler.post(statsLoop);}if(state==PeerConnection.PeerConnectionState.DISCONNECTED)listener.status("Đường video gián đoạn · có thể kết nối lại");}
        });
        if(pc==null){fail("Không khởi tạo được WebRTC");return;}
        pc.addTransceiver(MediaStreamTrack.MediaType.MEDIA_TYPE_VIDEO,new RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.RECV_ONLY));
        DataChannel.Init p=new DataChannel.Init();p.ordered=false;p.maxRetransmits=0;pointer=pc.createDataChannel("pointer",p);control=pc.createDataChannel("control",new DataChannel.Init());
        pc.createOffer(new SdpObserver(){
            public void onCreateSuccess(SessionDescription sdp){synchronized(RemoteSession.this){if(!closed&&pc!=null)pc.setLocalDescription(sdpObserver(),sdp);}}
            public void onSetSuccess(){}public void onCreateFailure(String e){fail(e);}public void onSetFailure(String e){fail(e);}
        },new MediaConstraints());
        handler.postDelayed(()->{if(!closed&&track==null)fail("Chưa nhận được video sau 25 giây. Kiểm tra bộ mã hóa GPU và đường UDP, rồi kết nối lại.");},25000);
    }
    synchronized void attach(MediaStreamTrack incoming){if(closed||!(incoming instanceof VideoTrack)||incoming==track)return;if(track!=null)track.removeSink(sink);track=(VideoTrack)incoming;track.addSink(sink);}
    SdpObserver sdpObserver(){return new SdpObserver(){public void onCreateSuccess(SessionDescription s){}public void onSetSuccess(){}public void onCreateFailure(String e){fail(e);}public void onSetFailure(String e){fail(e);}};}
    synchronized void sendOffer(){if(closed||sentOffer||pc==null||pc.getLocalDescription()==null)return;sentOffer=true;SessionDescription sdp=pc.getLocalDescription();socket.send(json("type","offer","sdp",json("type","offer","sdp",sdp.description),"options",json("width",width,"fps",fps,"bitrate",bitrate)).toString());listener.status("Đang mở bộ mã hóa GPU…");}
    synchronized void send(JSONObject v){
        if(closed)return;
        boolean motion=v.optString("type").equals("move")||v.optString("type").equals("relative");
        DataChannel dc=motion?pointer:control;byte[] bytes=v.toString().getBytes(StandardCharsets.UTF_8);
        if(dc!=null&&dc.state()==DataChannel.State.OPEN){if(dc.bufferedAmount()<32768)dc.send(new DataChannel.Buffer(ByteBuffer.wrap(bytes),false));}
        else if(socket!=null)socket.send(v.toString());
    }
    void release(){send(json("type","release"));}
    void fail(String text){if(!closed)listener.fatal(text);}
    final Runnable statsLoop=new Runnable(){public void run(){synchronized(RemoteSession.this){if(closed||pc==null)return;pc.getStats(report->{
        if(closed)return;
        RTCStats inbound=null,pair=null;
        for(RTCStats stat:report.getStatsMap().values()){if(stat.getType().equals("inbound-rtp")&&"video".equals(stat.getMembers().get("kind")))inbound=stat;if(stat.getType().equals("candidate-pair")&&"succeeded".equals(stat.getMembers().get("state")))pair=stat;}
        if(inbound==null)return;
        if(android.os.Build.HARDWARE.contains("ranchu")||android.os.Build.HARDWARE.contains("goldfish"))android.util.Log.d("SuperConStats",inbound.toString());
        Map<String,Object> m=inbound.getMembers();long frames=number(m.get("framesDecoded")).longValue(),bytes=number(m.get("bytesReceived")).longValue(),now=android.os.SystemClock.elapsedRealtime();
        double actual=previousTime==0?0:(frames-previousFrames)*1000.0/(now-previousTime),mbps=previousTime==0?0:(bytes-previousBytes)*.008/(now-previousTime);
        double rtt=pair==null?0:number(pair.getMembers().get("currentRoundTripTime")).doubleValue()*1000;
        String decoder=String.valueOf(m.getOrDefault("decoderImplementation","Android decoder"));
        listener.stats(String.format(Locale.ROOT,"%.0f fps · %.1f Mbps · RTT %.0f ms\n%s · %s",actual,mbps,rtt,encoder,decoder));
        previousFrames=frames;previousBytes=bytes;previousTime=now;
      });}handler.postDelayed(this,1000);}};
    static Number number(Object v){return v instanceof Number?(Number)v:0;}
    @Override public void close(){
        PeerConnection oldPc;PeerConnectionFactory oldFactory;DataChannel oldPointer,oldControl;VideoTrack oldTrack;WebSocket oldSocket;
        synchronized(this){
            if(closed)return;release();closed=true;handler.removeCallbacksAndMessages(null);
            oldPc=pc;pc=null;oldFactory=factory;factory=null;oldPointer=pointer;pointer=null;oldControl=control;control=null;oldTrack=track;track=null;oldSocket=socket;socket=null;
        }
        // Native disposal waits for the signaling thread: never hold the lock its callbacks use.
        if(oldSocket!=null){oldSocket.close(1000,"Client closed");oldSocket.cancel();}
        if(oldTrack!=null)oldTrack.removeSink(sink);
        if(oldPointer!=null){oldPointer.close();oldPointer.dispose();}if(oldControl!=null){oldControl.close();oldControl.dispose();}
        if(oldPc!=null){oldPc.close();oldPc.dispose();}if(oldFactory!=null)oldFactory.dispose();
        http.dispatcher().executorService().shutdown();http.connectionPool().evictAll();
    }
}
