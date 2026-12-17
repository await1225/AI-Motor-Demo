/*
 * ble-bridge.js — 在 Capacitor App 裡模擬 Web Bluetooth（navigator.bluetooth）
 *
 *  ihm03_dashboard.html 原本用瀏覽器的 Web Bluetooth；Android 的 App（WebView）沒有這個功能。
 *  這個檔用 @capacitor-community/bluetooth-le 的原生藍牙，做出同樣的 navigator.bluetooth，
 *  網頁本身不用改。
 *
 *  - 只在 App 裡啟用；在一般瀏覽器（Chrome、Bluefy）裡什麼都不做
 *  - 只實作網頁用到的部分：requestDevice、getDevices、gatt.connect / disconnect、
 *    getPrimaryServices、getCharacteristics、startNotifications、writeValue*
 */
import { Capacitor } from "@capacitor/core";
import { BleClient } from "@capacitor-community/bluetooth-le";

(function () {
  if (!Capacitor.isNativePlatform()) return;

  const KEY_NAME = "ihm03_dev_name";       /* 記住裝置名稱（getDevices 用） */
  let inited = null;

  function init() {
    if (!inited) {
      inited = BleClient.initialize().then(() =>
        BleClient.setDisplayStrings({
          scanning: "搜尋中…",
          cancel: "取消",
          availableDevices: "可連線的裝置",
          noDeviceFound: "找不到裝置",
        }).catch(() => {})
      );
    }
    return inited;
  }

  function memGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function memSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 略過 */ } }

  /* 取消或找不到 → 跟瀏覽器一樣丟 NotFoundError，網頁就會停止嘗試 */
  function notFound(msg) {
    const e = new Error(msg || "User cancelled the requestDevice() chooser.");
    e.name = "NotFoundError";
    return e;
  }

  /* 簡單的事件機制（網頁用 addEventListener） */
  function emitter(obj) {
    const map = {};
    obj.addEventListener = (t, f) => { (map[t] = map[t] || []).push(f); };
    obj.removeEventListener = (t, f) => { map[t] = (map[t] || []).filter(x => x !== f); };
    obj._emit = (t, ev) => { (map[t] || []).forEach(f => { try { f(ev); } catch (e) { console.error(e); } }); };
    return obj;
  }

  function makeChar(dev, svcUuid, c) {
    const ch = emitter({ uuid: c.uuid, properties: c.properties || {}, value: null });
    ch.startNotifications = async () => {
      await BleClient.startNotifications(dev.id, svcUuid, c.uuid, (v) => {
        ch.value = v;
        ch._emit("characteristicvaluechanged", { target: ch });
      });
      return ch;
    };
    ch.stopNotifications = async () => { await BleClient.stopNotifications(dev.id, svcUuid, c.uuid); return ch; };
    const dv = (data) => {
      const u8 = data instanceof Uint8Array ? data : new Uint8Array(data.buffer || data);
      return new DataView(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));
    };
    ch.writeValueWithoutResponse = (data) => BleClient.writeWithoutResponse(dev.id, svcUuid, c.uuid, dv(data));
    ch.writeValueWithResponse    = (data) => BleClient.write(dev.id, svcUuid, c.uuid, dv(data));
    ch.writeValue = ch.properties.writeWithoutResponse && !ch.properties.write
      ? ch.writeValueWithoutResponse
      : ch.writeValueWithResponse;
    return ch;
  }

  function makeService(dev, s) {
    const chars = s.characteristics.map(c => makeChar(dev, s.uuid, c));
    return {
      uuid: s.uuid,
      getCharacteristics: async () => chars,
      getCharacteristic: async (u) => {
        const f = chars.find(c => c.uuid.toLowerCase() === String(u).toLowerCase());
        if (!f) throw notFound("No characteristic " + u);
        return f;
      },
    };
  }

  function makeDevice(id, name) {
    const dev = emitter({ id, name: name || "" });
    let services = [];
    const gatt = {
      device: dev,
      connected: false,
      connect: async () => {
        await init();
        await BleClient.connect(id, () => {
          gatt.connected = false;
          dev._emit("gattserverdisconnected", { target: dev });
        });
        gatt.connected = true;
        services = (await BleClient.getServices(id)).map(s => makeService(dev, s));
        return gatt;
      },
      disconnect: () => {
        BleClient.disconnect(id).catch(() => {});
      },
      getPrimaryServices: async () => services,
      getPrimaryService: async (u) => {
        const f = services.find(s => s.uuid.toLowerCase() === String(u).toLowerCase());
        if (!f) throw notFound("No service " + u);
        return f;
      },
    };
    dev.gatt = gatt;
    return dev;
  }

  /* 網頁的篩選條件 → 原生掃描條件（原生一次只接受一組：有名稱就用名稱，否則用廠商代碼） */
  function toNative(opts) {
    const o = {};
    if (opts && opts.optionalServices) o.optionalServices = opts.optionalServices;
    if (!opts || opts.acceptAllDevices || !opts.filters) return o;
    const byName = opts.filters.find(f => f.namePrefix || f.name);
    if (byName) {
      if (byName.namePrefix) o.namePrefix = byName.namePrefix;
      else o.name = byName.name;
      return o;
    }
    const byMfr = opts.filters.find(f => f.manufacturerData);
    if (byMfr) {
      o.manufacturerData = byMfr.manufacturerData.map(m => ({ companyIdentifier: m.companyIdentifier }));
    }
    return o;
  }

  const bluetooth = {
    requestDevice: async (opts) => {
      await init();
      let d;
      try {
        d = await BleClient.requestDevice(toNative(opts));
      } catch (e) {
        throw notFound(e && e.message);
      }
      memSet(KEY_NAME, d.name || "");
      return makeDevice(d.deviceId, d.name);
    },
    /* Android 可以直接用記住的位址連線，不用重新掃描 */
    getDevices: async () => {
      const id = memGet("ihm03_dev");
      return id ? [makeDevice(id, memGet(KEY_NAME) || "")] : [];
    },
    getAvailability: async () => true,
  };

  try {
    Object.defineProperty(navigator, "bluetooth", { value: bluetooth, configurable: true });
  } catch (e) {
    window.navigator.bluetooth = bluetooth;
  }
})();
