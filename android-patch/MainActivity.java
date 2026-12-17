package com.nero.ihm03;

import android.os.Bundle;
import android.view.WindowManager;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        /* App 開著時螢幕不自動關閉（關了會停止接收資料） */
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        /* 範本原本的 EdgeToEdge.enable(this) 拿掉：網頁頂端才不會被狀態列蓋住 */
    }
}
