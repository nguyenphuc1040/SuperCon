package app.supercon.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import okhttp3.*;
import org.json.*;
import java.io.IOException;
import java.util.concurrent.TimeUnit;

/** Cached list paints immediately; live discovery never sends a pairing credential. */
final class DeviceRepository {
    interface Callback {void result(JSONArray peers,boolean fresh,String message);}
    final SharedPreferences prefs;
    final OkHttpClient http=new OkHttpClient.Builder().callTimeout(10,TimeUnit.SECONDS).build();
    DeviceRepository(Context context){prefs=context.getSharedPreferences("device-list",Context.MODE_PRIVATE);}
    String source(){return prefs.getString("source","");}
    void source(String url){prefs.edit().putString("source",MainActivity.normalize(url)).apply();}
    JSONArray cached(){try{return new JSONArray(prefs.getString("peers","[]"));}catch(JSONException e){return new JSONArray();}}
    void seed(String json){try{JSONArray peers=new JSONArray(json);prefs.edit().putString("peers",peers.toString()).apply();}catch(JSONException ignored){}}
    void refresh(Callback callback){
        if(source().isEmpty()){callback.result(cached(),false,"Thêm máy tính đầu tiên để tải danh sách Tailscale.");return;}
        Request request=new Request.Builder().url(source()+"/api/discovery").build();
        http.newCall(request).enqueue(new okhttp3.Callback(){
            public void onFailure(Call call,IOException e){callback.result(cached(),false,"Đang hiển thị máy đã lưu. Bật Tailscale và mở SuperCon trên máy nguồn để cập nhật.");}
            public void onResponse(Call call,Response response){try(Response r=response){
                if(!r.isSuccessful())throw new IOException("Máy nguồn chưa hỗ trợ danh sách tự động; cập nhật SuperCon Desktop.");
                JSONArray peers=new JSONObject(r.body().string()).getJSONArray("peers");prefs.edit().putString("peers",peers.toString()).apply();callback.result(peers,true,"Đã cập nhật từ Tailscale");
            }catch(Exception e){callback.result(cached(),false,e.getMessage());}}
        });
    }
    void close(){http.dispatcher().cancelAll();http.dispatcher().executorService().shutdown();http.connectionPool().evictAll();}
}
