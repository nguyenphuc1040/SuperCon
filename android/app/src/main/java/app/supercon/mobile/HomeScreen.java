package app.supercon.mobile;

import android.graphics.Typeface;
import android.view.Gravity;
import android.widget.*;
import org.json.JSONObject;

/** Device-first home, shared visual language with the desktop shell. */
final class HomeScreen {
    static void render(MainActivity a){
        a.root();
        LinearLayout top=a.row();TextView brand=a.label("✳ SuperCon",23,a.FG);brand.setTypeface(Typeface.create("serif",Typeface.BOLD));top.addView(brand,new LinearLayout.LayoutParams(0,-2,1));
        Button plus=a.button("＋",a::showSourceDialog),settings=a.button("☰",a::showAppSettings);plus.setContentDescription("Thêm máy tính");settings.setContentDescription("Cài đặt");
        for(Button b:new Button[]{plus,settings}){b.setTextSize(23);b.setBackgroundColor(android.graphics.Color.TRANSPARENT);top.addView(b,new LinearLayout.LayoutParams(a.dp(48),a.dp(48)));}a.add(a.root,top);
        ScrollView scroll=new ScrollView(a);LinearLayout content=a.column();scroll.addView(content);a.root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        TextView title=a.label("Thiết bị của bạn",32,a.FG);title.setTypeface(Typeface.create("serif",Typeface.NORMAL));title.setPadding(a.dp(4),a.dp(30),a.dp(4),a.dp(5));a.add(content,title);
        a.add(content,a.label("Không gian làm việc, trong tầm tay.",14,a.MUTED));
        a.searchField=a.field("Tìm máy tính…",false);a.add(content,a.searchField);a.searchField.addTextChangedListener(new android.text.TextWatcher(){public void beforeTextChanged(CharSequence s,int start,int count,int after){}public void onTextChanged(CharSequence s,int start,int before,int count){a.renderDevices();}public void afterTextChanged(android.text.Editable e){}});
        LinearLayout heading=a.row();TextView label=a.label("MÁY TÍNH TRONG TAILSCALE",11,a.MUTED);heading.addView(label,new LinearLayout.LayoutParams(0,-2,1));heading.addView(a.button("↻",a::refreshDiscovery));a.add(content,heading);
        a.devices=a.column();a.add(content,a.devices);
        a.message=a.label(a.lastStatus,12,a.MUTED);a.add(content,a.message);
        a.add(content,a.label("Mở SuperCon trên máy đích. Mã ghép nối chỉ cần nhập khi kết nối một máy lần đầu hoặc khi chủ máy đổi mã.",12,a.MUTED));
    }
    static void addPeer(MainActivity a,JSONObject peer,boolean fresh){
        boolean windows="windows".equals(peer.optString("os")),online=peer.optBoolean("online");
        LinearLayout row=a.row();row.setPadding(a.dp(15),a.dp(12),a.dp(10),a.dp(12));row.setBackground(a.shape(a.PANEL));row.setMinimumHeight(a.dp(84));
        TextView icon=a.label(windows?"▱":"◇",26,a.MUTED);row.addView(icon,new LinearLayout.LayoutParams(a.dp(42),-2));
        LinearLayout info=a.column();TextView name=a.label(peer.optString("name"),15,a.FG);name.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));name.setPadding(0,0,0,a.dp(4));info.addView(name);
        TextView address=a.label(peer.optString("ip"),12,a.MUTED);address.setPadding(0,0,0,a.dp(3));info.addView(address);
        TextView state=a.label(!windows?"Chưa hỗ trợ nhận điều khiển":fresh?(online?"Trực tuyến":"Ngoại tuyến"):"Đã lưu · đang cập nhật",11,windows&&online&&fresh?a.ONLINE:a.MUTED);state.setPadding(0,0,0,0);info.addView(state);row.addView(info,new LinearLayout.LayoutParams(0,-2,1));
        TextView arrow=a.label("›",26,a.MUTED);row.addView(arrow);row.setAlpha(windows&&(!fresh||online)?1f:.48f);
        if(windows&&(!fresh||online)){row.setClickable(true);row.setFocusable(true);row.setOnClickListener(v->a.selectPeer(peer));row.setContentDescription("Kết nối "+peer.optString("name"));}
        a.add(a.devices,row);
    }
}
