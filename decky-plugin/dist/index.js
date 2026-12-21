const manifest = {"name":"Cloud Rig"};
const API_VERSION = 3;
const internalAPIConnection = window.__DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit;
if (!internalAPIConnection) {
    throw new Error('[@decky/api]: Failed to connect to the loader as as the loader API was not initialized. This is likely a bug in Decky Loader.');
}
let api;
try {
    api = internalAPIConnection.connect(API_VERSION, manifest.name);
}
catch {
    api = internalAPIConnection.connect(1, manifest.name);
    console.warn(`[@decky/api] Requested API version ${API_VERSION} but the running loader only supports version 1. Some features may not work.`);
}
if (api._version != API_VERSION) {
    console.warn(`[@decky/api] Requested API version ${API_VERSION} but the running loader only supports version ${api._version}. Some features may not work.`);
}
const callable = api.callable;
const toaster = api.toaster;
const definePlugin = (fn) => {
    return (...args) => {
        return fn(...args);
    };
};

var DefaultContext = {
  color: undefined,
  size: undefined,
  className: undefined,
  style: undefined,
  attr: undefined
};
var IconContext = SP_REACT.createContext && /*#__PURE__*/SP_REACT.createContext(DefaultContext);

var _excluded = ["attr", "size", "title"];
function _objectWithoutProperties(e, t) { if (null == e) return {}; var o, r, i = _objectWithoutPropertiesLoose(e, t); if (Object.getOwnPropertySymbols) { var n = Object.getOwnPropertySymbols(e); for (r = 0; r < n.length; r++) o = n[r], -1 === t.indexOf(o) && {}.propertyIsEnumerable.call(e, o) && (i[o] = e[o]); } return i; }
function _objectWithoutPropertiesLoose(r, e) { if (null == r) return {}; var t = {}; for (var n in r) if ({}.hasOwnProperty.call(r, n)) { if (-1 !== e.indexOf(n)) continue; t[n] = r[n]; } return t; }
function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
function ownKeys(e, r) { var t = Object.keys(e); if (Object.getOwnPropertySymbols) { var o = Object.getOwnPropertySymbols(e); r && (o = o.filter(function (r) { return Object.getOwnPropertyDescriptor(e, r).enumerable; })), t.push.apply(t, o); } return t; }
function _objectSpread(e) { for (var r = 1; r < arguments.length; r++) { var t = null != arguments[r] ? arguments[r] : {}; r % 2 ? ownKeys(Object(t), true).forEach(function (r) { _defineProperty(e, r, t[r]); }) : Object.getOwnPropertyDescriptors ? Object.defineProperties(e, Object.getOwnPropertyDescriptors(t)) : ownKeys(Object(t)).forEach(function (r) { Object.defineProperty(e, r, Object.getOwnPropertyDescriptor(t, r)); }); } return e; }
function _defineProperty(e, r, t) { return (r = _toPropertyKey(r)) in e ? Object.defineProperty(e, r, { value: t, enumerable: true, configurable: true, writable: true }) : e[r] = t, e; }
function _toPropertyKey(t) { var i = _toPrimitive(t, "string"); return "symbol" == typeof i ? i : i + ""; }
function _toPrimitive(t, r) { if ("object" != typeof t || !t) return t; var e = t[Symbol.toPrimitive]; if (void 0 !== e) { var i = e.call(t, r); if ("object" != typeof i) return i; throw new TypeError("@@toPrimitive must return a primitive value."); } return ("string" === r ? String : Number)(t); }
function Tree2Element(tree) {
  return tree && tree.map((node, i) => /*#__PURE__*/SP_REACT.createElement(node.tag, _objectSpread({
    key: i
  }, node.attr), Tree2Element(node.child)));
}
function GenIcon(data) {
  return props => /*#__PURE__*/SP_REACT.createElement(IconBase, _extends({
    attr: _objectSpread({}, data.attr)
  }, props), Tree2Element(data.child));
}
function IconBase(props) {
  var elem = conf => {
    var attr = props.attr,
      size = props.size,
      title = props.title,
      svgProps = _objectWithoutProperties(props, _excluded);
    var computedSize = size || conf.size || "1em";
    var className;
    if (conf.className) className = conf.className;
    if (props.className) className = (className ? className + " " : "") + props.className;
    return /*#__PURE__*/SP_REACT.createElement("svg", _extends({
      stroke: "currentColor",
      fill: "currentColor",
      strokeWidth: "0"
    }, conf.attr, attr, svgProps, {
      className: className,
      style: _objectSpread(_objectSpread({
        color: props.color || conf.color
      }, conf.style), props.style),
      height: computedSize,
      width: computedSize,
      xmlns: "http://www.w3.org/2000/svg"
    }), title && /*#__PURE__*/SP_REACT.createElement("title", null, title), props.children);
  };
  return IconContext !== undefined ? /*#__PURE__*/SP_REACT.createElement(IconContext.Consumer, null, conf => elem(conf)) : elem(DefaultContext);
}

// THIS FILE IS AUTO GENERATED
function FaWifi (props) {
  return GenIcon({"attr":{"viewBox":"0 0 640 512"},"child":[{"tag":"path","attr":{"d":"M634.91 154.88C457.74-8.99 182.19-8.93 5.09 154.88c-6.66 6.16-6.79 16.59-.35 22.98l34.24 33.97c6.14 6.1 16.02 6.23 22.4.38 145.92-133.68 371.3-133.71 517.25 0 6.38 5.85 16.26 5.71 22.4-.38l34.24-33.97c6.43-6.39 6.3-16.82-.36-22.98zM320 352c-35.35 0-64 28.65-64 64s28.65 64 64 64 64-28.65 64-64-28.65-64-64-64zm202.67-83.59c-115.26-101.93-290.21-101.82-405.34 0-6.9 6.1-7.12 16.69-.57 23.15l34.44 33.99c6 5.92 15.66 6.32 22.05.8 83.95-72.57 209.74-72.41 293.49 0 6.39 5.52 16.05 5.13 22.05-.8l34.44-33.99c6.56-6.46 6.33-17.06-.56-23.15z"},"child":[]}]})(props);
}function FaShieldAlt (props) {
  return GenIcon({"attr":{"viewBox":"0 0 512 512"},"child":[{"tag":"path","attr":{"d":"M466.5 83.7l-192-80a48.15 48.15 0 0 0-36.9 0l-192 80C27.7 91.1 16 108.6 16 128c0 198.5 114.5 335.7 221.5 380.3 11.8 4.9 25.1 4.9 36.9 0C360.1 472.6 496 349.3 496 128c0-19.4-11.7-36.9-29.5-44.3zM256.1 446.3l-.1-381 175.9 73.3c-3.3 151.4-82.1 261.1-175.8 307.7z"},"child":[]}]})(props);
}function FaRedo (props) {
  return GenIcon({"attr":{"viewBox":"0 0 512 512"},"child":[{"tag":"path","attr":{"d":"M500.33 0h-47.41a12 12 0 0 0-12 12.57l4 82.76A247.42 247.42 0 0 0 256 8C119.34 8 7.9 119.53 8 256.19 8.1 393.07 119.1 504 256 504a247.1 247.1 0 0 0 166.18-63.91 12 12 0 0 0 .48-17.43l-34-34a12 12 0 0 0-16.38-.55A176 176 0 1 1 402.1 157.8l-101.53-4.87a12 12 0 0 0-12.57 12v47.41a12 12 0 0 0 12 12h200.33a12 12 0 0 0 12-12V12a12 12 0 0 0-12-12z"},"child":[]}]})(props);
}function FaPowerOff (props) {
  return GenIcon({"attr":{"viewBox":"0 0 512 512"},"child":[{"tag":"path","attr":{"d":"M400 54.1c63 45 104 118.6 104 201.9 0 136.8-110.8 247.7-247.5 248C120 504.3 8.2 393 8 256.4 7.9 173.1 48.9 99.3 111.8 54.2c11.7-8.3 28-4.8 35 7.7L162.6 90c5.9 10.5 3.1 23.8-6.6 31-41.5 30.8-68 79.6-68 134.9-.1 92.3 74.5 168.1 168 168.1 91.6 0 168.6-74.2 168-169.1-.3-51.8-24.7-101.8-68.1-134-9.7-7.2-12.4-20.5-6.5-30.9l15.8-28.1c7-12.4 23.2-16.1 34.8-7.8zM296 264V24c0-13.3-10.7-24-24-24h-32c-13.3 0-24 10.7-24 24v240c0 13.3 10.7 24 24 24h32c13.3 0 24-10.7 24-24z"},"child":[]}]})(props);
}function FaPlug (props) {
  return GenIcon({"attr":{"viewBox":"0 0 384 512"},"child":[{"tag":"path","attr":{"d":"M320,32a32,32,0,0,0-64,0v96h64Zm48,128H16A16,16,0,0,0,0,176v32a16,16,0,0,0,16,16H32v32A160.07,160.07,0,0,0,160,412.8V512h64V412.8A160.07,160.07,0,0,0,352,256V224h16a16,16,0,0,0,16-16V176A16,16,0,0,0,368,160ZM128,32a32,32,0,0,0-64,0v96h64Z"},"child":[]}]})(props);
}function FaGamepad (props) {
  return GenIcon({"attr":{"viewBox":"0 0 640 512"},"child":[{"tag":"path","attr":{"d":"M480.07 96H160a160 160 0 1 0 114.24 272h91.52A160 160 0 1 0 480.07 96zM248 268a12 12 0 0 1-12 12h-52v52a12 12 0 0 1-12 12h-24a12 12 0 0 1-12-12v-52H84a12 12 0 0 1-12-12v-24a12 12 0 0 1 12-12h52v-52a12 12 0 0 1 12-12h24a12 12 0 0 1 12 12v52h52a12 12 0 0 1 12 12zm216 76a40 40 0 1 1 40-40 40 40 0 0 1-40 40zm64-96a40 40 0 1 1 40-40 40 40 0 0 1-40 40z"},"child":[]}]})(props);
}function FaCloud (props) {
  return GenIcon({"attr":{"viewBox":"0 0 640 512"},"child":[{"tag":"path","attr":{"d":"M537.6 226.6c4.1-10.7 6.4-22.4 6.4-34.6 0-53-43-96-96-96-19.7 0-38.1 6-53.3 16.2C367 64.2 315.3 32 256 32c-88.4 0-160 71.6-160 160 0 2.7.1 5.4.2 8.1C40.2 219.8 0 273.2 0 336c0 79.5 64.5 144 144 144h368c70.7 0 128-57.3 128-128 0-61.9-44-113.6-102.4-125.4z"},"child":[]}]})(props);
}

const getSettings = callable("get_settings");
const saveSettings = callable("save_settings");
const getStatus = callable("get_status");
const wakePc = callable("wake_pc");
const powerAction = callable("power_action");
const restartService = callable("restart_service");
const setCaffeinate = callable("set_caffeinate");
const setWatchdog = callable("set_watchdog");
const killProcess = callable("kill_process");
const launchApp = callable("launch_app");
const selectProfile = callable("select_profile");
const smartPlugWake = callable("smart_plug_wake");
const finishAndSleep = callable("finish_and_sleep");
const setPowerPlan = callable("set_power_plan");
const getApps = callable("get_apps");
const terminateStream = callable("terminate_stream");
const checkUpdate = callable("check_update");
const applyUpdate = callable("apply_update");
function notify(title, body) {
    toaster.toast({ title, body });
}
function Content() {
    const [status, setStatus] = SP_REACT.useState(null);
    const [settings, setSettings] = SP_REACT.useState({
        lanIp: "192.168.1.111",
        tailscaleIp: "100.118.122.66",
        mac: "F0:2F:74:34:F6:57",
        port: 8787,
        pin: "2312",
        smartPlugWebhook: "",
        tempAlertThreshold: 83,
        githubRepo: "bgencses-ship-it/cloud-rig",
    });
    const [apps, setApps] = SP_REACT.useState([]);
    const [showSettings, setShowSettings] = SP_REACT.useState(false);
    const [armedKey, setArmedKey] = SP_REACT.useState(null);
    const [busy, setBusy] = SP_REACT.useState(false);
    const lastTempAlertRef = SP_REACT.useRef(0);
    const refresh = SP_REACT.useCallback(async () => {
        try {
            const next = await getStatus();
            setStatus(next);
            if (next.online) {
                getApps().then((r) => {
                    if (r?.ok && Array.isArray(r.apps))
                        setApps(r.apps.slice(0, 4));
                }).catch(() => { });
            }
            const threshold = settings.tempAlertThreshold ?? 83;
            const temp = next?.gpu?.tempC ?? 0;
            const now = Date.now();
            if (next.online && temp >= threshold && now - lastTempAlertRef.current > 120000) {
                lastTempAlertRef.current = now;
                notify("GPU Sicaklik Uyarisi", `${next.gpu?.name || "RTX"} ${temp}°C seviyesine ulasti!`);
            }
        }
        catch {
            // ignore transient poll error
        }
    }, [settings.tempAlertThreshold]);
    SP_REACT.useEffect(() => {
        getSettings().then(setSettings).catch(() => { });
        refresh();
        const timer = setInterval(refresh, 3000);
        return () => clearInterval(timer);
    }, [refresh]);
    SP_REACT.useEffect(() => {
        if (!armedKey)
            return;
        const t = setTimeout(() => setArmedKey(null), 5000);
        return () => clearTimeout(t);
    }, [armedKey]);
    const runDoubleTap = async (key, fn, successFallback) => {
        if (armedKey !== key) {
            setArmedKey(key);
            return;
        }
        setArmedKey(null);
        setBusy(true);
        try {
            const res = await fn();
            if (res.ok) {
                notify("Cloud Rig", res.message || successFallback);
                await refresh();
            }
            else {
                notify("Hata", res.error || "Islem basarisiz.");
            }
        }
        finally {
            setBusy(false);
        }
    };
    const serverLabel = status?.services?.streaming?.serverName && status.services.streaming.serverName !== "None"
        ? status.services.streaming.serverName
        : "Apollo/Sunshine";
    const gpu = status?.gpu;
    const cpu = status?.cpu;
    const vramUsedGb = ((gpu?.vramUsedMb || 0) / 1024).toFixed(1);
    const vramTotalGb = ((gpu?.vramTotalMb || 0) / 1024).toFixed(1);
    const ramUsedGb = ((cpu?.ramUsedMb || 0) / 1024).toFixed(1);
    return (SP_JSX.jsxs(SP_JSX.Fragment, { children: [SP_JSX.jsxs(DFL.PanelSection, { title: "Durum & Telemetri", children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.Field, { label: status?.online ? `${status.hostName || "Safak-PC"} (${status.source})` : "Safak-PC (Cevrimdisi)", icon: SP_JSX.jsx(FaWifi, { color: status?.online ? "#10b981" : "#f59e0b" }), children: status?.online
                                ? (status.stream?.activeSession ? "Aktif Akis" : "Hazir")
                                : "Kapali / Uyku" }) }), status?.online && gpu ? (SP_JSX.jsxs(SP_JSX.Fragment, { children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.Field, { label: gpu.name || "NVIDIA GPU", children: `${gpu.tempC ?? 0}°C • ${gpu.loadPct ?? 0}% (NVENC ${gpu.encoderPct ?? 0}%)` }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.Field, { label: "VRAM & Guc", children: `${vramUsedGb}/${vramTotalGb} GB • ${gpu.powerW ?? 0}W` }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.Field, { label: "CPU & RAM", children: `${cpu?.loadPct ?? 0}% • ${ramUsedGb} GB` }) })] })) : (SP_JSX.jsxs(SP_JSX.Fragment, { children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: async () => {
                                        setBusy(true);
                                        try {
                                            const res = await wakePc();
                                            notify("Wake-on-LAN", res.ok ? (res.message || "Paket gonderildi") : (res.error || "Hata"));
                                        }
                                        finally {
                                            setBusy(false);
                                        }
                                    }, children: "PC'yi Uyandir (Wake-on-LAN)" }) }), Boolean(settings.smartPlugWebhook) && (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: async () => {
                                        setBusy(true);
                                        try {
                                            const res = await smartPlugWake();
                                            notify("Akilli Priz", res.ok ? (res.message || "Acma sinyali gonderildi") : (res.error || "Hata"));
                                        }
                                        finally {
                                            setBusy(false);
                                        }
                                    }, children: SP_JSX.jsxs("div", { style: { display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }, children: [SP_JSX.jsx(FaPlug, {}), SP_JSX.jsx("span", { children: "Akilli Priz ile Ac" })] }) }) }))] }))] }), status?.online && (SP_JSX.jsxs(SP_JSX.Fragment, { children: [SP_JSX.jsxs(DFL.PanelSection, { title: "Hizli Baslat & Profil", children: [(apps.length > 0 ? apps : [{ name: "VODKA Launcher", key: "vodka" }]).map((app) => (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: async () => {
                                        setBusy(true);
                                        try {
                                            const res = await launchApp(app.key);
                                            notify(app.name, res.ok ? (res.message || "Baslatildi") : (res.error || "Hata"));
                                        }
                                        finally {
                                            setBusy(false);
                                        }
                                    }, children: SP_JSX.jsxs("div", { style: { display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }, children: [SP_JSX.jsx(FaGamepad, {}), SP_JSX.jsx("span", { children: app.name })] }) }) }, app.key))), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: async () => {
                                        setBusy(true);
                                        try {
                                            const nextPlan = status.powerPlan === "performance" ? "balanced" : "performance";
                                            const res = await setPowerPlan(nextPlan);
                                            notify("Guc Plani", res.ok ? (res.message || nextPlan) : (res.error || "Hata"));
                                            await refresh();
                                        }
                                        finally {
                                            setBusy(false);
                                        }
                                    }, children: status.powerPlan === "performance"
                                        ? "Guc Plani: Performans (Dengeliye Al)"
                                        : "Guc Plani: Dengeli (Performansa Al)" }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: async () => {
                                        setBusy(true);
                                        try {
                                            const targetProfile = status.source === "Tailscale" ? "deck-remote" : "deck-oled-native";
                                            const res = await selectProfile(targetProfile);
                                            notify("Profil", res.ok
                                                ? (targetProfile === "deck-remote" ? "Dis Ag (60Hz) secildi" : "Deck OLED 90Hz HDR secildi")
                                                : (res.error || "Hata"));
                                            await refresh();
                                        }
                                        finally {
                                            setBusy(false);
                                        }
                                    }, children: status.source === "Tailscale"
                                        ? "Dis Ag Profiline Gec (60Hz)"
                                        : "LAN Profiline Gec (90Hz HDR)" }) })] }), SP_JSX.jsxs(DFL.PanelSection, { title: "Guc & Kurtarma", children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: () => runDoubleTap("finish-sleep", () => finishAndSleep(false), "Oyunlar kapatildi, uyku moduna geciliyor."), children: SP_JSX.jsxs("div", { style: { display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }, children: [SP_JSX.jsx(FaPowerOff, {}), SP_JSX.jsx("span", { children: armedKey === "finish-sleep" ? "Onayla: Kapat & Uyut" : "Oyun Bitti → Uyut" })] }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: () => runDoubleTap("finish-shutdown", () => finishAndSleep(true), "Oyunlar kapatildi, PC kapatiliyor."), children: SP_JSX.jsx("span", { children: armedKey === "finish-shutdown" ? "Onayla: Kapat & PC Kapat" : "Oyun Bitti → PC Kapat" }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: () => runDoubleTap("sleep", () => powerAction("sleep"), "Uyku moduna geciliyor."), children: SP_JSX.jsx("span", { children: armedKey === "sleep" ? "Onaylamak icin tekrar bas (Uyku)" : "Uyku Modu" }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: () => runDoubleTap("term-stream", () => terminateStream(), "Yayin sonlandirildi."), children: armedKey === "term-stream" ? "Onayla: Yayini Kes" : "Aktif Yayini Kes" }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: async () => {
                                        setBusy(true);
                                        try {
                                            const res = await restartService("streaming");
                                            notify("Servis", res.ok ? (res.message || "Yeniden baslatildi") : (res.error || "Hata"));
                                            await refresh();
                                        }
                                        finally {
                                            setBusy(false);
                                        }
                                    }, children: SP_JSX.jsxs("div", { style: { display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }, children: [SP_JSX.jsx(FaRedo, {}), SP_JSX.jsx("span", { children: `${serverLabel} Yeniden Baslat` })] }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: async () => {
                                        setBusy(true);
                                        try {
                                            const res = await restartService("audio");
                                            notify("Ses Servisi", res.ok ? (res.message || "Sifirlandi") : (res.error || "Hata"));
                                        }
                                        finally {
                                            setBusy(false);
                                        }
                                    }, children: "Ses Servisini Sifirla" }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: async () => {
                                        setBusy(true);
                                        try {
                                            const res = await powerAction("lock");
                                            notify("Oturum", res.ok ? (res.message || "Kilitlendi") : (res.error || "Hata"));
                                        }
                                        finally {
                                            setBusy(false);
                                        }
                                    }, children: "Oturumu Kilitle" }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: () => runDoubleTap("reboot", () => powerAction("reboot"), "Yeniden baslatiliyor."), children: armedKey === "reboot" ? "Onaylamak icin tekrar bas (Reboot)" : "Yeniden Baslat" }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: () => runDoubleTap("shutdown", () => powerAction("shutdown"), "Bilgisayar kapatiliyor."), children: armedKey === "shutdown" ? "Onaylamak icin tekrar bas (Kapat)" : "Bilgisayari Kapat" }) })] }), SP_JSX.jsxs(DFL.PanelSection, { title: "Indirme Modu & Watchdog", children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ToggleField, { label: "Bosta Otomatik Uyku", description: `${status.watchdog?.idleMinutes ?? 30} dk bosta kalinca uyut`, checked: Boolean(status.watchdog?.enabled), onChange: async (checked) => {
                                        await setWatchdog(checked, status.watchdog?.idleMinutes ?? 30, status.watchdog?.autoHealStreaming ?? true, status.watchdog?.autoHealTailscale ?? true);
                                        await refresh();
                                    } }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ToggleField, { label: "Tailscale Oto-Kurtarma", description: "Duserse servisi otomatik yeniden baslat", checked: status.watchdog?.autoHealTailscale !== false, onChange: async (checked) => {
                                        await setWatchdog(Boolean(status.watchdog?.enabled), status.watchdog?.idleMinutes ?? 30, status.watchdog?.autoHealStreaming ?? true, checked);
                                        await refresh();
                                    } }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", onClick: async () => {
                                        const isActive = Boolean(status.watchdog?.caffeinate?.active);
                                        await setCaffeinate(isActive ? "off" : "indefinite", 0);
                                        notify("Indirme Modu", isActive ? "Kapatildi" : "Suresiz acildi");
                                        await refresh();
                                    }, children: status.watchdog?.caffeinate?.active ? "Indirme Modu: ACIK (Kapat)" : "Indirme Modu: KAPALI (Suresiz Ac)" }) })] }), status.processes && status.processes.length > 0 && (SP_JSX.jsx(DFL.PanelSection, { title: "Calisan Surecler (Kurtarma)", children: status.processes.map((proc) => {
                            const key = `kill-${proc.pid}`;
                            return (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: () => runDoubleTap(key, () => killProcess(proc.pid), `${proc.name} kapatildi.`), children: armedKey === key
                                        ? `Onayla: ${proc.name} Sonlandir`
                                        : `${proc.name} (${proc.ramMb} MB) • Sonlandir` }) }, proc.pid));
                        }) }))] })), SP_JSX.jsxs(DFL.PanelSection, { title: "Baglanti Ayarlari", children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", onClick: () => setShowSettings((prev) => !prev), children: SP_JSX.jsxs("div", { style: { display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }, children: [SP_JSX.jsx(FaShieldAlt, {}), SP_JSX.jsx("span", { children: showSettings ? "Ayarlari Gizle" : "IP / MAC / PIN Ayarlari" })] }) }) }), showSettings && (SP_JSX.jsxs(SP_JSX.Fragment, { children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "LAN IP", value: settings.lanIp, onChange: (e) => setSettings({ ...settings, lanIp: e.target.value }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "Tailscale IP", value: settings.tailscaleIp, onChange: (e) => setSettings({ ...settings, tailscaleIp: e.target.value }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "MAC (WoL)", value: settings.mac, onChange: (e) => setSettings({ ...settings, mac: e.target.value }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "Port", value: String(settings.port), onChange: (e) => setSettings({ ...settings, port: Number(e.target.value) || 8787 }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "PIN", bIsPassword: true, value: settings.pin, onChange: (e) => setSettings({ ...settings, pin: e.target.value }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "Akilli Priz Webhook", value: settings.smartPlugWebhook || "", onChange: (e) => setSettings({ ...settings, smartPlugWebhook: e.target.value }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "GitHub Repo (Guncelleme)", value: settings.githubRepo || "", onChange: (e) => setSettings({ ...settings, githubRepo: e.target.value }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", onClick: async () => {
                                        const saved = await saveSettings(settings);
                                        setSettings(saved);
                                        notify("Cloud Rig", "Ayarlar kaydedildi.");
                                        await refresh();
                                    }, children: "Ayarlari Kaydet" }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: async () => {
                                        setBusy(true);
                                        try {
                                            const chk = await checkUpdate();
                                            if (!chk.ok) {
                                                notify("Guncelleme", chk.error || "Kontrol edilemedi.");
                                                return;
                                            }
                                            if (!chk.hasUpdate || !chk.downloadUrl) {
                                                notify("Guncelleme", `Zaten en guncel surumdesin (v${chk.currentVersion}).`);
                                                return;
                                            }
                                            notify("Guncelleme", `v${chk.latestVersion} indiriliyor...`);
                                            const upd = await applyUpdate(chk.downloadUrl);
                                            notify("Guncelleme", upd.ok ? (upd.message || "Tamamlandi") : (upd.error || "Hata"));
                                        }
                                        finally {
                                            setBusy(false);
                                        }
                                    }, children: "GitHub'dan Guncelleme Kontrol Et" }) })] }))] })] }));
}
var index = definePlugin(() => {
    return {
        name: "Cloud Rig",
        titleView: SP_JSX.jsx("div", { children: "Cloud Rig" }),
        content: SP_JSX.jsx(Content, {}),
        icon: SP_JSX.jsx(FaCloud, {}),
        onDismount() { },
    };
});

export { index as default };
//# sourceMappingURL=index.js.map
