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
function FaTimes (props) {
  return GenIcon({"attr":{"viewBox":"0 0 352 512"},"child":[{"tag":"path","attr":{"d":"M242.72 256l100.07-100.07c12.28-12.28 12.28-32.19 0-44.48l-22.24-22.24c-12.28-12.28-32.19-12.28-44.48 0L176 189.28 75.93 89.21c-12.28-12.28-32.19-12.28-44.48 0L9.21 111.45c-12.28 12.28-12.28 32.19 0 44.48L109.28 256 9.21 356.07c-12.28 12.28-12.28 32.19 0 44.48l22.24 22.24c12.28 12.28 32.2 12.28 44.48 0L176 322.72l100.07 100.07c12.28 12.28 32.2 12.28 44.48 0l22.24-22.24c12.28-12.28 12.28-32.19 0-44.48L242.72 256z"},"child":[]}]})(props);
}function FaSyncAlt (props) {
  return GenIcon({"attr":{"viewBox":"0 0 512 512"},"child":[{"tag":"path","attr":{"d":"M370.72 133.28C339.458 104.008 298.888 87.962 255.848 88c-77.458.068-144.328 53.178-162.791 126.85-1.344 5.363-6.122 9.15-11.651 9.15H24.103c-7.498 0-13.194-6.807-11.807-14.176C33.933 94.924 134.813 8 256 8c66.448 0 126.791 26.136 171.315 68.685L463.03 40.97C478.149 25.851 504 36.559 504 57.941V192c0 13.255-10.745 24-24 24H345.941c-21.382 0-32.09-25.851-16.971-40.971l41.75-41.749zM32 296h134.059c21.382 0 32.09 25.851 16.971 40.971l-41.75 41.75c31.262 29.273 71.835 45.319 114.876 45.28 77.418-.07 144.315-53.144 162.787-126.849 1.344-5.363 6.122-9.15 11.651-9.15h57.304c7.498 0 13.194 6.807 11.807 14.176C478.067 417.076 377.187 504 256 504c-66.448 0-126.791-26.136-171.315-68.685L48.97 471.03C33.851 486.149 8 475.441 8 454.059V320c0-13.255 10.745-24 24-24z"},"child":[]}]})(props);
}function FaShieldAlt (props) {
  return GenIcon({"attr":{"viewBox":"0 0 512 512"},"child":[{"tag":"path","attr":{"d":"M466.5 83.7l-192-80a48.15 48.15 0 0 0-36.9 0l-192 80C27.7 91.1 16 108.6 16 128c0 198.5 114.5 335.7 221.5 380.3 11.8 4.9 25.1 4.9 36.9 0C360.1 472.6 496 349.3 496 128c0-19.4-11.7-36.9-29.5-44.3zM256.1 446.3l-.1-381 175.9 73.3c-3.3 151.4-82.1 261.1-175.8 307.7z"},"child":[]}]})(props);
}function FaRedo (props) {
  return GenIcon({"attr":{"viewBox":"0 0 512 512"},"child":[{"tag":"path","attr":{"d":"M500.33 0h-47.41a12 12 0 0 0-12 12.57l4 82.76A247.42 247.42 0 0 0 256 8C119.34 8 7.9 119.53 8 256.19 8.1 393.07 119.1 504 256 504a247.1 247.1 0 0 0 166.18-63.91 12 12 0 0 0 .48-17.43l-34-34a12 12 0 0 0-16.38-.55A176 176 0 1 1 402.1 157.8l-101.53-4.87a12 12 0 0 0-12.57 12v47.41a12 12 0 0 0 12 12h200.33a12 12 0 0 0 12-12V12a12 12 0 0 0-12-12z"},"child":[]}]})(props);
}function FaPowerOff (props) {
  return GenIcon({"attr":{"viewBox":"0 0 512 512"},"child":[{"tag":"path","attr":{"d":"M400 54.1c63 45 104 118.6 104 201.9 0 136.8-110.8 247.7-247.5 248C120 504.3 8.2 393 8 256.4 7.9 173.1 48.9 99.3 111.8 54.2c11.7-8.3 28-4.8 35 7.7L162.6 90c5.9 10.5 3.1 23.8-6.6 31-41.5 30.8-68 79.6-68 134.9-.1 92.3 74.5 168.1 168 168.1 91.6 0 168.6-74.2 168-169.1-.3-51.8-24.7-101.8-68.1-134-9.7-7.2-12.4-20.5-6.5-30.9l15.8-28.1c7-12.4 23.2-16.1 34.8-7.8zM296 264V24c0-13.3-10.7-24-24-24h-32c-13.3 0-24 10.7-24 24v240c0 13.3 10.7 24 24 24h32c13.3 0 24-10.7 24-24z"},"child":[]}]})(props);
}function FaCloud (props) {
  return GenIcon({"attr":{"viewBox":"0 0 640 512"},"child":[{"tag":"path","attr":{"d":"M537.6 226.6c4.1-10.7 6.4-22.4 6.4-34.6 0-53-43-96-96-96-19.7 0-38.1 6-53.3 16.2C367 64.2 315.3 32 256 32c-88.4 0-160 71.6-160 160 0 2.7.1 5.4.2 8.1C40.2 219.8 0 273.2 0 336c0 79.5 64.5 144 144 144h368c70.7 0 128-57.3 128-128 0-61.9-44-113.6-102.4-125.4z"},"child":[]}]})(props);
}

const PLUGIN_VERSION = "1.8.0";
const getSettings = callable("get_settings");
const saveSettings = callable("save_settings");
const getStatus = callable("get_status");
const wakePc = callable("wake_pc");
const powerAction = callable("power_action");
const closeGame = callable("close_game");
const finishAndSleep = callable("finish_and_sleep");
const terminateStream = callable("terminate_stream");
const ramBoost = callable("ram_boost");
const cleanDisk = callable("clean_disk");
const runPingTest = callable("run_ping_test");
const sendKey = callable("send_key");
const setOverlayLevel = callable("set_overlay_level");
const restartService = callable("restart_service");
const setDownloadShutdown = callable("set_download_shutdown");
const setWatchdog = callable("set_watchdog");
const killProcess = callable("kill_process");
const smartPlugAction = callable("smart_plug_action");
const checkUpdate = callable("check_update");
const applyUpdate = callable("apply_update");
const getSaveStatus = callable("get_save_status");
const syncSavesNow = callable("sync_saves_now");
const resolveSaveConflict = callable("resolve_save_conflict");
const notifyGameClosed = callable("notify_game_closed");
function fmtSaveStamp(ms) {
    if (!ms)
        return "--";
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, "0");
    return `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fmtSaveMb(bytes) {
    if (!bytes)
        return "0 KB";
    return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
function notify(title, body) {
    toaster.toast({ title, body });
}
const C = {
    surface: "#0d1118",
    surface2: "#151b26",
    border: "rgba(255,255,255,0.09)",
    text: "#f8fafc",
    soft: "#cbd5e1",
    muted: "#8492a6",
    cyan: "#38bdf8",
    emerald: "#10b981",
    amber: "#f59e0b",
    rose: "#f43f5e",
};
const segWrapStyle = {
    display: "flex",
    gap: 7,
    padding: 5,
    background: "#080b10",
    border: `1px solid ${C.border}`,
    borderRadius: 10,
    width: "100%",
};
const grid2Style = {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: 10,
    width: "100%",
    padding: "3px 0",
};
const grid3Style = {
    display: "grid",
    gridTemplateColumns: "1fr 1fr 1fr",
    gap: 10,
    width: "100%",
    padding: "3px 0",
};
function segBtnStyle(active) {
    return {
        flex: 1,
        minWidth: 0,
        padding: "6px 2px",
        fontSize: 11,
        fontWeight: 600,
        borderRadius: 7,
        background: active ? "#1b2434" : "transparent",
        border: active ? "1px solid rgba(56,189,248,0.5)" : "1px solid transparent",
        color: active ? C.cyan : C.muted,
        textAlign: "center",
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
    };
}
function actionBtnStyle(tone = "soft", armed = false) {
    const palette = {
        soft: { bg: C.surface2, border: C.border, color: C.text },
        cyan: { bg: "rgba(56,189,248,0.12)", border: "rgba(56,189,248,0.38)", color: C.cyan },
        emerald: { bg: "rgba(16,185,129,0.12)", border: "rgba(16,185,129,0.38)", color: C.emerald },
        amber: { bg: "rgba(245,158,11,0.12)", border: "rgba(245,158,11,0.38)", color: C.amber },
        rose: { bg: "rgba(244,63,94,0.13)", border: "rgba(244,63,94,0.42)", color: C.rose },
    }[armed ? "rose" : tone];
    return {
        minWidth: 0,
        width: "100%",
        minHeight: 36,
        padding: "9px 7px",
        fontSize: 11.5,
        fontWeight: 600,
        lineHeight: 1.2,
        borderRadius: 10,
        background: armed ? "rgba(244,63,94,0.28)" : palette.bg,
        border: `1px solid ${armed ? C.rose : palette.border}`,
        color: armed ? "#ffffff" : palette.color,
        textAlign: "center",
    };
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
        tuyaRegion: "eu",
        tuyaAccessId: "",
        tuyaAccessSecret: "",
        tuyaDeviceId: "",
        tuyaSwitchCode: "switch_1",
        tempAlertThreshold: 83,
        githubRepo: "bgencses-ship-it/cloud-rig",
    });
    const [showSettings, setShowSettings] = SP_REACT.useState(false);
    const [showAllApps, setShowAllApps] = SP_REACT.useState(false);
    const [showKeys, setShowKeys] = SP_REACT.useState(false);
    const [overlayLevel, setOverlayLevelState] = SP_REACT.useState(0);
    const [saveStatus, setSaveStatus] = SP_REACT.useState(null);
    const [armedKey, setArmedKey] = SP_REACT.useState(null);
    const [busy, setBusy] = SP_REACT.useState(false);
    const lastTempAlertRef = SP_REACT.useRef(0);
    const refresh = SP_REACT.useCallback(async () => {
        try {
            const next = await getStatus();
            setStatus(next);
            if (typeof next.overlayLevel === "number") {
                setOverlayLevelState(next.overlayLevel);
            }
            getSaveStatus().then(setSaveStatus).catch(() => { });
            if (next.syncedPlug) {
                getSettings().then(setSettings).catch(() => { });
                notify("Akıllı Priz", "Tuya ayarları PC'den otomatik senkronize edildi!");
            }
            const threshold = settings.tempAlertThreshold ?? 83;
            const temp = next?.gpu?.tempC ?? 0;
            const now = Date.now();
            if (next.online && temp >= threshold && now - lastTempAlertRef.current > 120000) {
                lastTempAlertRef.current = now;
                notify("GPU Sıcaklık Uyarısı", `${next.gpu?.name || "RTX"} ${temp}°C seviyesine ulaştı!`);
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
        const t = setTimeout(() => setArmedKey(null), 4500);
        return () => clearTimeout(t);
    }, [armedKey]);
    const runAction = async (fn, title, fallback) => {
        setBusy(true);
        try {
            const res = await fn();
            if (res.ok) {
                notify(title, res.message || fallback);
                await refresh();
            }
            else {
                notify("Hata", res.error || "İşlem başarısız.");
            }
        }
        finally {
            setBusy(false);
        }
    };
    const runDoubleTap = async (key, fn, successFallback) => {
        if (armedKey !== key) {
            setArmedKey(key);
            return;
        }
        setArmedKey(null);
        await runAction(fn, "Cloud Rig", successFallback);
    };
    const serverLabel = status?.services?.streaming?.serverName && status.services.streaming.serverName !== "None"
        ? status.services.streaming.serverName
        : "Apollo";
    const gpu = status?.gpu;
    const cpu = status?.cpu;
    const temp = gpu?.tempC ?? 0;
    const tempColor = temp >= 82 ? C.rose : temp >= 72 ? C.amber : C.emerald;
    const gpuLoad = Math.min(100, Math.max(0, gpu?.loadPct ?? 0));
    const vramUsedGb = ((gpu?.vramUsedMb || 0) / 1024).toFixed(1);
    const vramTotalGb = ((gpu?.vramTotalMb || 0) / 1024).toFixed(1);
    const vramPct = gpu?.vramTotalMb ? Math.min(100, Math.round(((gpu.vramUsedMb || 0) / gpu.vramTotalMb) * 100)) : 0;
    const ramUsedGb = ((cpu?.ramUsedMb || 0) / 1024).toFixed(1);
    const procs = status?.processes || [];
    const visibleProcs = showAllApps ? procs : procs.slice(0, 5);
    const idleMins = status?.watchdog?.idleMinutes ?? 30;
    const isGamingNow = Boolean(status?.stream?.activeSession || gpuLoad >= 35);
    const streamHealthLabel = !isGamingNow
        ? "Hazır"
        : temp >= 83
            ? `Sıcak ${temp}°C`
            : (gpu?.encoderPct ?? 0) >= 88
                ? `NVENC %${gpu?.encoderPct}`
                : gpuLoad >= 97
                    ? "GPU Tam Yük"
                    : (cpu?.loadPct ?? 0) >= 92
                        ? "CPU Darboğaz"
                        : "Sağlıklı";
    const streamHealthColor = !isGamingNow
        ? C.muted
        : temp >= 83
            ? C.rose
            : (gpu?.encoderPct ?? 0) >= 88 || gpuLoad >= 97 || (cpu?.loadPct ?? 0) >= 92
                ? C.amber
                : C.emerald;
    const hasLocalPlug = Boolean((settings.tuyaAccessId && settings.tuyaAccessSecret && settings.tuyaDeviceId) ||
        settings.smartPlugWebhook);
    const hasAnyPlug = hasLocalPlug || Boolean(status?.smartPlug?.enabled);
    return (SP_JSX.jsxs(SP_JSX.Fragment, { children: [SP_JSX.jsxs(DFL.PanelSection, { title: "Durum & Telemetri", children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs("div", { style: {
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                padding: "9px 11px",
                                background: C.surface,
                                border: `1px solid ${C.border}`,
                                borderRadius: 11,
                                width: "100%",
                                boxSizing: "border-box",
                            }, children: [SP_JSX.jsxs("div", { style: { display: "flex", alignItems: "center", gap: 8, minWidth: 0 }, children: [SP_JSX.jsx("span", { style: {
                                                width: 8,
                                                height: 8,
                                                borderRadius: "50%",
                                                background: status?.online ? C.emerald : C.amber,
                                                boxShadow: `0 0 8px ${status?.online ? C.emerald : C.amber}`,
                                                flexShrink: 0,
                                            } }), SP_JSX.jsx("span", { style: { fontSize: 13, fontWeight: 700, color: C.text }, children: status?.hostName || "Safak-PC" })] }), SP_JSX.jsx("span", { style: {
                                        fontSize: 10.5,
                                        fontWeight: 600,
                                        padding: "3px 8px",
                                        borderRadius: 999,
                                        border: `1px solid ${!status?.online
                                            ? "rgba(245,158,11,0.4)"
                                            : status.stream?.activeSession
                                                ? "rgba(56,189,248,0.45)"
                                                : "rgba(16,185,129,0.4)"}`,
                                        background: !status?.online
                                            ? "rgba(245,158,11,0.12)"
                                            : status.stream?.activeSession
                                                ? "rgba(56,189,248,0.12)"
                                                : "rgba(16,185,129,0.12)",
                                        color: !status?.online ? C.amber : status.stream?.activeSession ? C.cyan : C.emerald,
                                    }, children: !status?.online
                                        ? "Çevrimdışı"
                                        : status.stream?.activeSession
                                            ? `Yayın · ${status.source}`
                                            : `Canlı · ${status.source}` })] }) }), status?.online && gpu ? (SP_JSX.jsxs(SP_JSX.Fragment, { children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 7, width: "100%" }, children: [SP_JSX.jsxs("div", { style: { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 11, padding: "8px 10px" }, children: [SP_JSX.jsx("div", { style: { fontSize: 9.5, color: C.muted, textTransform: "uppercase", fontWeight: 600 }, children: "GPU S\u0131cakl\u0131k" }), SP_JSX.jsxs("div", { style: { fontSize: 18, fontWeight: 800, color: tempColor, fontVariantNumeric: "tabular-nums" }, children: [temp, "\u00B0C"] }), SP_JSX.jsxs("div", { style: { fontSize: 10, color: C.muted, fontVariantNumeric: "tabular-nums" }, children: ["Fan %", gpu.fanPct ?? 0, " \u00B7 NV %", gpu.encoderPct ?? 0] })] }), SP_JSX.jsxs("div", { style: { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 11, padding: "8px 10px" }, children: [SP_JSX.jsx("div", { style: { fontSize: 9.5, color: C.muted, textTransform: "uppercase", fontWeight: 600 }, children: "GPU Y\u00FCk" }), SP_JSX.jsxs("div", { style: { fontSize: 18, fontWeight: 800, color: C.text, fontVariantNumeric: "tabular-nums" }, children: ["%", gpuLoad] }), SP_JSX.jsx("div", { style: { height: 4, background: "rgba(255,255,255,0.08)", borderRadius: 99, overflow: "hidden", marginTop: 4 }, children: SP_JSX.jsx("div", { style: { width: `${gpuLoad}%`, height: "100%", background: `linear-gradient(90deg, ${C.cyan}, ${C.emerald})` } }) })] }), SP_JSX.jsxs("div", { style: { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 11, padding: "8px 10px" }, children: [SP_JSX.jsx("div", { style: { fontSize: 9.5, color: C.muted, textTransform: "uppercase", fontWeight: 600 }, children: "VRAM" }), SP_JSX.jsxs("div", { style: { fontSize: 15, fontWeight: 800, color: C.text, fontVariantNumeric: "tabular-nums" }, children: [vramUsedGb, " ", SP_JSX.jsxs("span", { style: { fontSize: 10.5, color: C.muted, fontWeight: 500 }, children: ["/ ", vramTotalGb, " GB"] })] }), SP_JSX.jsx("div", { style: { height: 4, background: "rgba(255,255,255,0.08)", borderRadius: 99, overflow: "hidden", marginTop: 5 }, children: SP_JSX.jsx("div", { style: { width: `${vramPct}%`, height: "100%", background: `linear-gradient(90deg, ${C.cyan}, ${C.emerald})` } }) })] }), SP_JSX.jsxs("div", { style: { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 11, padding: "8px 10px" }, children: [SP_JSX.jsx("div", { style: { fontSize: 9.5, color: C.muted, textTransform: "uppercase", fontWeight: 600 }, children: "G\u00FC\u00E7 & Sistem" }), SP_JSX.jsxs("div", { style: { fontSize: 16, fontWeight: 800, color: C.text, fontVariantNumeric: "tabular-nums" }, children: [gpu.powerW ?? 0, " W"] }), SP_JSX.jsxs("div", { style: { fontSize: 10, color: C.muted, fontVariantNumeric: "tabular-nums" }, children: ["CPU %", cpu?.loadPct ?? 0, " \u00B7 ", ramUsedGb, " GB"] })] })] }) }), status.fps?.active && status.fps?.fps ? (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs("div", { style: {
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        gap: 8,
                                        padding: "7px 10px",
                                        background: C.surface,
                                        border: `1px solid ${C.border}`,
                                        borderRadius: 9,
                                        fontVariantNumeric: "tabular-nums",
                                        width: "100%",
                                        boxSizing: "border-box",
                                    }, children: [SP_JSX.jsx("span", { style: { fontSize: 11, fontWeight: 700, color: C.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }, children: `FPS · ${status.fps.app || "Oyun"}` }), SP_JSX.jsxs("span", { style: { display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }, children: [SP_JSX.jsx("span", { style: {
                                                        fontSize: 13,
                                                        fontWeight: 800,
                                                        color: status.fps.fps >= 55 ? C.emerald : status.fps.fps >= 35 ? C.amber : C.rose,
                                                    }, children: `${status.fps.fps} FPS` }), SP_JSX.jsx("span", { style: { fontSize: 10, color: C.muted }, children: `${status.fps.frameTimeMs}ms · %1: ${status.fps.low1PctFps}` })] })] }) })) : null, SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs("div", { style: {
                                        display: "flex",
                                        justifyContent: "space-between",
                                        gap: 6,
                                        padding: "6px 10px",
                                        background: C.surface,
                                        border: `1px solid ${C.border}`,
                                        borderRadius: 9,
                                        fontSize: 10.5,
                                        color: C.soft,
                                        fontVariantNumeric: "tabular-nums",
                                        width: "100%",
                                        boxSizing: "border-box",
                                    }, children: [SP_JSX.jsx("span", { style: { color: (status.network?.downMBs ?? 0) >= 1.5 ? C.cyan : C.soft }, children: `↓ ${(status.network?.downMBs ?? 0).toFixed(1)} MB/s` }), SP_JSX.jsx("span", { style: { color: streamHealthColor, fontWeight: 600 }, children: streamHealthLabel }), SP_JSX.jsx("span", { style: { color: C.muted }, children: status.disks && status.disks.length > 0
                                                ? status.disks.slice(0, 2).map((d) => `${d.drive} ${d.freeGb}GB`).join(" · ")
                                                : "Disk --" })] }) })] })) : (SP_JSX.jsxs(SP_JSX.Fragment, { children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: () => runAction(() => wakePc(), "PC Açılıyor", "Uyandırma komutu gönderildi."), children: SP_JSX.jsxs("div", { style: { display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }, children: [SP_JSX.jsx(FaPowerOff, {}), SP_JSX.jsx("span", { children: hasLocalPlug ? "PC'yi Aç (Priz + WoL)" : "PC'yi Uyandır (Wake-on-LAN)" })] }) }) }), hasLocalPlug && (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs(DFL.Focusable, { "flow-children": "horizontal", style: grid3Style, children: [SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("emerald"), onClick: () => runAction(() => smartPlugAction("on"), "Akıllı Priz", "Priz açıldı."), children: "Prizi A\u00E7" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("amber", armedKey === "off-plug-cycle"), onClick: () => runDoubleTap("off-plug-cycle", () => smartPlugAction("cycle"), "10sn sıfırlama tamamlandı."), children: armedKey === "off-plug-cycle" ? "Onayla?" : "10sn Sıfırla" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("rose", armedKey === "off-plug-off"), onClick: () => runDoubleTap("off-plug-off", () => smartPlugAction("off"), "Priz kapatıldı."), children: armedKey === "off-plug-off" ? "Onayla?" : "Kapat" })] }) }))] })), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs("div", { style: { width: "100%", padding: "3px 0" }, children: [SP_JSX.jsxs("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }, children: [SP_JSX.jsx("span", { style: { fontSize: 11.5, fontWeight: 600, color: C.soft }, children: "Oyun \u0130\u00E7i Overlay" }), SP_JSX.jsx("span", { style: { fontSize: 10, color: overlayLevel > 0 ? C.cyan : C.muted }, children: overlayLevel === 0
                                                ? "Kapalı"
                                                : overlayLevel === 1
                                                    ? "PC Oyun FPS"
                                                    : overlayLevel === 2
                                                        ? "Yatay Bar · FPS · GPU · CPU · Ping"
                                                        : "Detaylı + Grafik · VRAM · Pil" })] }), SP_JSX.jsx(DFL.Focusable, { "flow-children": "horizontal", style: segWrapStyle, children: [
                                        { lvl: 0, label: "Kapalı" },
                                        { lvl: 1, label: "Sev 1" },
                                        { lvl: 2, label: "Sev 2" },
                                        { lvl: 3, label: "Sev 3" },
                                    ].map((opt) => (SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: segBtnStyle(overlayLevel === opt.lvl), onClick: async () => {
                                            setOverlayLevelState(opt.lvl);
                                            await runAction(() => setOverlayLevel(opt.lvl), "Overlay", `Seviye ${opt.lvl}`);
                                        }, children: opt.label }, opt.lvl))) })] }) })] }), status?.online && (SP_JSX.jsxs(SP_JSX.Fragment, { children: [SP_JSX.jsxs(DFL.PanelSection, { title: "G\u00FC\u00E7 & Oyun Kontrol\u00FC", children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs(DFL.Focusable, { "flow-children": "horizontal", style: grid2Style, children: [SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("amber", armedKey === "close-game"), onClick: () => runDoubleTap("close-game", () => closeGame(), "Aktif oyun kapatıldı."), children: armedKey === "close-game" ? "Onayla?" : "Oyunu Kapat" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("soft", armedKey === "term-stream"), onClick: () => runDoubleTap("term-stream", () => terminateStream(), "Yayın sonlandırıldı."), children: armedKey === "term-stream" ? "Onayla?" : "Yayını Kes" })] }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs(DFL.Focusable, { "flow-children": "horizontal", style: grid2Style, children: [SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("amber", armedKey === "finish-sleep"), onClick: () => runDoubleTap("finish-sleep", () => finishAndSleep(false), "Oyunlar kapatıldı, uyutuluyor."), children: armedKey === "finish-sleep" ? "Onayla: Uyut" : "Kapat - Uyut" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("rose", armedKey === "finish-shutdown"), onClick: () => runDoubleTap("finish-shutdown", () => finishAndSleep(true), "Oyunlar kapatıldı, PC kapatılıyor."), children: armedKey === "finish-shutdown" ? "Onayla: Kapat" : "Kapat - PC Kapat" })] }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs(DFL.Focusable, { "flow-children": "horizontal", style: grid2Style, children: [SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("soft", armedKey === "sleep"), onClick: () => runDoubleTap("sleep", () => powerAction("sleep"), "Uyku moduna geçiliyor."), children: armedKey === "sleep" ? "Onayla?" : "Uyku Modu" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("soft"), onClick: () => runAction(() => powerAction("lock"), "Oturum", "Kilitlendi."), children: "Oturumu Kilitle" })] }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs(DFL.Focusable, { "flow-children": "horizontal", style: grid2Style, children: [SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("amber", armedKey === "reboot"), onClick: () => runDoubleTap("reboot", () => powerAction("reboot"), "Yeniden başlatılıyor."), children: armedKey === "reboot" ? "Onayla?" : "Yeniden Başlat" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("rose", armedKey === "shutdown"), onClick: () => runDoubleTap("shutdown", () => powerAction("shutdown"), "Bilgisayar kapatılıyor."), children: armedKey === "shutdown" ? "Onayla?" : "PC'yi Kapat" })] }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs("div", { style: { width: "100%", padding: "3px 0" }, children: [SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: {
                                                ...actionBtnStyle("soft"),
                                                marginBottom: showKeys ? 10 : 0,
                                            }, onClick: () => setShowKeys((prev) => !prev), children: showKeys ? "Klavye Kısayolları ▲" : "Klavye Kısayolları ▼" }), showKeys && (SP_JSX.jsxs(SP_JSX.Fragment, { children: [SP_JSX.jsxs(DFL.Focusable, { "flow-children": "horizontal", style: { ...grid3Style, marginBottom: 8 }, children: [SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("soft"), onClick: () => runAction(() => sendKey("enter"), "Kısayol", "Enter gönderildi."), children: "Enter" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("soft"), onClick: () => runAction(() => sendKey("esc"), "Kısayol", "Esc gönderildi."), children: "Esc" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("soft"), onClick: () => runAction(() => sendKey("space"), "Kısayol", "Space gönderildi."), children: "Space" })] }), SP_JSX.jsxs(DFL.Focusable, { "flow-children": "horizontal", style: { ...grid3Style, marginBottom: 8 }, children: [SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("soft"), onClick: () => runAction(() => sendKey("alt_tab"), "Kısayol", "Alt+Tab gönderildi."), children: "Alt+Tab" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("soft"), onClick: () => runAction(() => sendKey("win_d"), "Kısayol", "Win+D gönderildi."), children: "Win+D" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("soft"), onClick: () => runAction(() => sendKey("alt_enter"), "Kısayol", "Alt+Enter gönderildi."), children: "Alt+Enter" })] }), SP_JSX.jsxs(DFL.Focusable, { "flow-children": "horizontal", style: { ...grid3Style, marginBottom: 8 }, children: [SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("cyan"), onClick: () => runAction(() => sendKey("win_alt_b"), "HDR", "Win+Alt+B gönderildi."), children: "HDR" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("soft"), onClick: () => runAction(() => sendKey("f5"), "Kısayol", "F5 gönderildi."), children: "F5" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("rose", armedKey === "key-altf4"), onClick: () => runDoubleTap("key-altf4", () => sendKey("alt_f4"), "Alt+F4 gönderildi."), children: armedKey === "key-altf4" ? "Onayla" : "Alt+F4" })] }), SP_JSX.jsxs(DFL.Focusable, { "flow-children": "horizontal", style: grid3Style, children: [SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("soft"), onClick: () => runAction(() => sendKey("f7"), "Kısayol", "F7 gönderildi."), children: "F7" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("soft"), onClick: () => runAction(() => sendKey("f9"), "Kısayol", "F9 gönderildi."), children: "F9" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("soft"), onClick: () => runAction(() => sendKey("f10"), "Kısayol", "F10 gönderildi."), children: "F10" })] })] }))] }) })] }), SP_JSX.jsxs(DFL.PanelSection, { title: "Otomasyon", children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ToggleField, { label: "Bo\u015Fta Otomatik Uyku", description: status.watchdog?.enabled ? `${idleMins} dk boşta kalınca uyut` : "Kapalı", checked: Boolean(status.watchdog?.enabled), onChange: async (checked) => {
                                        await setWatchdog(checked, idleMins, status.watchdog?.autoHealStreaming ?? true, status.watchdog?.autoHealTailscale ?? true);
                                        await refresh();
                                    } }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.Focusable, { "flow-children": "horizontal", style: segWrapStyle, children: [15, 30, 60, 120].map((mins) => (SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: segBtnStyle(idleMins === mins), onClick: async () => {
                                            await setWatchdog(true, mins, status.watchdog?.autoHealStreaming ?? true, status.watchdog?.autoHealTailscale ?? true);
                                            notify("Oto-Uyku", `${mins} dk olarak ayarlandı.`);
                                            await refresh();
                                        }, children: `${mins}dk` }, mins))) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ToggleField, { label: "\u0130ndirme Bitince Kapat", description: status.watchdog?.downloadShutdown?.enabled
                                        ? ((status.network?.downMBs ?? 0) >= 1.5
                                            ? `İzleniyor · ↓ ${(status.network?.downMBs ?? 0).toFixed(1)} MB/s`
                                            : "İndirme bitince PC + Priz kapanır")
                                        : "Bitişte PC + Priz 2'yi kes", checked: Boolean(status.watchdog?.downloadShutdown?.enabled), onChange: async (checked) => {
                                        await setDownloadShutdown(checked);
                                        notify("İndirme Takibi", checked ? "Bitince PC + Priz kapanacak." : "İptal edildi.");
                                        await refresh();
                                    } }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ToggleField, { label: `${serverLabel} Oto-Kurtarma`, checked: status.watchdog?.autoHealStreaming !== false, onChange: async (checked) => {
                                        await setWatchdog(Boolean(status.watchdog?.enabled), idleMins, checked, status.watchdog?.autoHealTailscale ?? true);
                                        await refresh();
                                    } }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ToggleField, { label: "Tailscale Oto-Kurtarma", checked: status.watchdog?.autoHealTailscale !== false, onChange: async (checked) => {
                                        await setWatchdog(Boolean(status.watchdog?.enabled), idleMins, status.watchdog?.autoHealStreaming ?? true, checked);
                                        await refresh();
                                    } }) })] }), procs.length > 0 && (SP_JSX.jsxs(DFL.PanelSection, { title: `Çalışan Uygulamalar (${procs.length})`, children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("cyan"), onClick: () => runAction(() => ramBoost(), "RAM Temizle", "Arka plan uygulamaları temizlendi."), children: "RAM Temizle" }) }), visibleProcs.map((proc) => {
                                const key = `kill-${proc.pid}`;
                                const armed = armedKey === key;
                                return (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs(DFL.Focusable, { "flow-children": "horizontal", style: {
                                            display: "flex",
                                            alignItems: "center",
                                            justifyContent: "space-between",
                                            gap: 10,
                                            padding: "8px 10px 8px 12px",
                                            background: C.surface,
                                            border: `1px solid ${C.border}`,
                                            borderRadius: 10,
                                            width: "100%",
                                            boxSizing: "border-box",
                                        }, children: [SP_JSX.jsxs("div", { style: { minWidth: 0, flex: 1 }, children: [SP_JSX.jsx("div", { style: {
                                                            fontSize: 12,
                                                            fontWeight: 600,
                                                            color: C.text,
                                                            whiteSpace: "nowrap",
                                                            overflow: "hidden",
                                                            textOverflow: "ellipsis",
                                                        }, children: proc.name }), SP_JSX.jsxs("div", { style: { fontSize: 10, color: C.muted, fontVariantNumeric: "tabular-nums" }, children: [proc.ramMb, " MB"] })] }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: {
                                                    minWidth: armed ? 60 : 34,
                                                    width: armed ? 60 : 34,
                                                    height: 32,
                                                    padding: 0,
                                                    borderRadius: 8,
                                                    display: "flex",
                                                    alignItems: "center",
                                                    justifyContent: "center",
                                                    fontSize: 10.5,
                                                    fontWeight: 700,
                                                    background: armed ? C.rose : "rgba(244,63,94,0.14)",
                                                    border: `1px solid ${armed ? C.rose : "rgba(244,63,94,0.4)"}`,
                                                    color: armed ? "#fff" : C.rose,
                                                    flexShrink: 0,
                                                }, onClick: () => runDoubleTap(key, () => killProcess(proc.pid), `${proc.name} kapatıldı.`), children: armed ? "Onayla" : SP_JSX.jsx(FaTimes, { size: 11 }) })] }) }, proc.pid));
                            }), procs.length > 5 && (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", onClick: () => setShowAllApps((prev) => !prev), children: showAllApps ? "Daha Az Göster" : `Tümünü Gör (${procs.length})` }) }))] })), SP_JSX.jsxs(DFL.PanelSection, { title: "Ak\u0131ll\u0131 Priz & Servisler", children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs(DFL.Focusable, { "flow-children": "horizontal", style: grid2Style, children: [SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("emerald"), onClick: () => runAction(() => cleanDisk(), "Disk Temizle", "Geçici dosyalar temizlendi."), children: "Disk Temizle" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("cyan"), onClick: () => runAction(() => runPingTest(), "Ping Testi", "Ağ testi tamamlandı."), children: "Ping Testi" })] }) }), hasAnyPlug && (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs(DFL.Focusable, { "flow-children": "horizontal", style: grid3Style, children: [SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("emerald"), onClick: () => runAction(() => smartPlugAction("on"), "Akıllı Priz", "Priz açıldı."), children: "A\u00E7" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("amber", armedKey === "plug-cycle"), onClick: () => runDoubleTap("plug-cycle", () => smartPlugAction("cycle"), "10sn sıfırlama başlatıldı."), children: armedKey === "plug-cycle" ? "Onayla?" : "10sn" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle("rose", armedKey === "plug-off"), onClick: () => runDoubleTap("plug-off", () => smartPlugAction("off"), "Priz kapatıldı."), children: armedKey === "plug-off" ? "Onayla?" : "Kapat" })] }) })), [
                                { key: "streaming", label: serverLabel, running: status.services?.streaming?.running },
                                { key: "tailscale", label: "Tailscale", running: status.services?.tailscale?.running },
                                { key: "audio", label: "Ses Servisi", running: status.services?.audio?.running },
                            ].map((svc) => (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs(DFL.Focusable, { "flow-children": "horizontal", style: {
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "space-between",
                                        padding: "8px 10px 8px 12px",
                                        background: C.surface,
                                        border: `1px solid ${C.border}`,
                                        borderRadius: 10,
                                        width: "100%",
                                        boxSizing: "border-box",
                                    }, children: [SP_JSX.jsxs("div", { style: { display: "flex", alignItems: "center", gap: 8 }, children: [SP_JSX.jsx("span", { style: {
                                                        width: 7,
                                                        height: 7,
                                                        borderRadius: "50%",
                                                        background: svc.running === false ? C.rose : C.emerald,
                                                    } }), SP_JSX.jsx("span", { style: { fontSize: 12, fontWeight: 600, color: C.text }, children: svc.label })] }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: {
                                                minWidth: 34,
                                                width: 34,
                                                height: 32,
                                                padding: 0,
                                                borderRadius: 8,
                                                display: "flex",
                                                alignItems: "center",
                                                justifyContent: "center",
                                                background: "rgba(255,255,255,0.06)",
                                                border: `1px solid ${C.border}`,
                                                color: C.soft,
                                            }, onClick: () => runAction(() => restartService(svc.key), svc.label, "Yeniden başlatıldı."), children: SP_JSX.jsx(FaRedo, { size: 11 }) })] }) }, svc.key)))] })] })), SP_JSX.jsxs(DFL.PanelSection, { title: "Bulut Kay\u0131tlar (Saves)", children: [(saveStatus?.conflicts || []).map((c) => (SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs("div", { style: {
                                background: "rgba(245,158,11,0.08)",
                                border: `1px solid rgba(245,158,11,0.45)`,
                                borderRadius: 11,
                                padding: "9px 10px",
                                width: "100%",
                                boxSizing: "border-box",
                            }, children: [SP_JSX.jsx("div", { style: { fontSize: 12, fontWeight: 700, color: C.amber, marginBottom: 4 }, children: `${c.name} · Kayıt Çakışması` }), SP_JSX.jsxs("div", { style: { fontSize: 10.5, color: C.soft, marginBottom: 2, fontVariantNumeric: "tabular-nums" }, children: [`Safak-PC: ${fmtSaveStamp(c.pcMtimeMs)} (${fmtSaveMb(c.pcBytes)})`, c.newerSide === "pc" && (SP_JSX.jsx("span", { style: { color: C.emerald, fontWeight: 700, marginLeft: 5 }, children: "\u2022 Daha Yeni" }))] }), SP_JSX.jsxs("div", { style: { fontSize: 10.5, color: C.soft, marginBottom: 8, fontVariantNumeric: "tabular-nums" }, children: [`Steam Deck: ${fmtSaveStamp(c.deckMtimeMs)} (${fmtSaveMb(c.deckBytes)})`, c.newerSide === "deck" && (SP_JSX.jsx("span", { style: { color: C.emerald, fontWeight: 700, marginLeft: 5 }, children: "\u2022 Daha Yeni" }))] }), SP_JSX.jsxs(DFL.Focusable, { "flow-children": "horizontal", style: grid2Style, children: [SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle(c.newerSide === "pc" ? "emerald" : "soft"), onClick: () => runAction(() => resolveSaveConflict(c.gameId, "pc"), "Kayıt Eşitlendi", "PC kaydı Deck'e indirildi."), children: "PC'yi Kullan" }), SP_JSX.jsx(DFL.DialogButton, { disabled: busy, style: actionBtnStyle(c.newerSide === "deck" ? "emerald" : "soft"), onClick: () => runAction(() => resolveSaveConflict(c.gameId, "deck"), "Kayıt Eşitlendi", "Deck kaydı PC'ye yüklendi."), children: "Deck'i Kullan" })] })] }) }, c.gameId))), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", fontSize: 11, color: C.muted, padding: "2px 0" }, children: [SP_JSX.jsx("span", { children: `${saveStatus?.gameCount ?? 0} oyun eşli${saveStatus?.pendingCount ? ` · ${saveStatus.pendingCount} bekliyor` : ""}` }), SP_JSX.jsx("span", { style: { fontVariantNumeric: "tabular-nums" }, children: saveStatus?.lastRunAt ? `Son: ${fmtSaveStamp(saveStatus.lastRunAt)}` : "Hazır" })] }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.DialogButton, { disabled: busy || Boolean(saveStatus?.syncing), style: actionBtnStyle("cyan"), onClick: () => runAction(() => syncSavesNow(), "Bulut Kayıtlar", "Kayıtlar eşitlendi."), children: saveStatus?.syncing ? "Eşitleniyor..." : "Save Eşitle" }) })] }), SP_JSX.jsxs(DFL.PanelSection, { title: "Sistem & Ayarlar", children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: busy, onClick: async () => {
                                setBusy(true);
                                try {
                                    const chk = await checkUpdate();
                                    if (!chk.ok) {
                                        notify("Güncelleme", chk.error || "Kontrol edilemedi.");
                                        return;
                                    }
                                    if (!chk.hasUpdate || !chk.downloadUrl) {
                                        notify("Güncelleme", `Zaten en güncel sürümdesin (v${chk.currentVersion}).`);
                                        return;
                                    }
                                    notify("Güncelleme", `v${chk.latestVersion} indiriliyor...`);
                                    const upd = await applyUpdate(chk.downloadUrl);
                                    notify("Güncelleme", upd.ok ? (upd.message || "Tamamlandı") : (upd.error || "Hata"));
                                }
                                finally {
                                    setBusy(false);
                                }
                            }, children: SP_JSX.jsxs("div", { style: { display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }, children: [SP_JSX.jsx(FaSyncAlt, {}), SP_JSX.jsx("span", { children: `Güncelleme Kontrol Et (v${PLUGIN_VERSION})` })] }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", onClick: () => setShowSettings((prev) => !prev), children: SP_JSX.jsxs("div", { style: { display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }, children: [SP_JSX.jsx(FaShieldAlt, {}), SP_JSX.jsx("span", { children: showSettings ? "Ayarları Gizle" : "Bağlantı Ayarları" })] }) }) }), showSettings && (SP_JSX.jsxs(SP_JSX.Fragment, { children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "LAN IP", value: settings.lanIp, onChange: (e) => setSettings({ ...settings, lanIp: e.target.value }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "Tailscale IP", value: settings.tailscaleIp, onChange: (e) => setSettings({ ...settings, tailscaleIp: e.target.value }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "MAC (WoL)", value: settings.mac, onChange: (e) => setSettings({ ...settings, mac: e.target.value }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "Port", value: String(settings.port), onChange: (e) => setSettings({ ...settings, port: Number(e.target.value) || 8787 }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "PIN", bIsPassword: true, value: settings.pin, onChange: (e) => setSettings({ ...settings, pin: e.target.value }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "Tuya Access ID", value: settings.tuyaAccessId || "", onChange: (e) => setSettings({ ...settings, tuyaAccessId: e.target.value }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "Tuya Access Secret", bIsPassword: true, value: settings.tuyaAccessSecret || "", onChange: (e) => setSettings({ ...settings, tuyaAccessSecret: e.target.value }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "Tuya Device ID", value: settings.tuyaDeviceId || "", onChange: (e) => setSettings({ ...settings, tuyaDeviceId: e.target.value }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs("div", { style: { width: "100%" }, children: [SP_JSX.jsx("div", { style: { fontSize: 11, fontWeight: 600, color: C.muted, marginBottom: 5 }, children: "Tuya Priz Soketi" }), SP_JSX.jsx(DFL.Focusable, { "flow-children": "horizontal", style: segWrapStyle, children: ["switch_1", "switch_2", "switch_3", "switch_4", "switch_5"].map((code, idx) => (SP_JSX.jsx(DFL.DialogButton, { style: segBtnStyle((settings.tuyaSwitchCode || "switch_1") === code), onClick: () => setSettings({ ...settings, tuyaSwitchCode: code }), children: `P${idx + 1}` }, code))) })] }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "Ak\u0131ll\u0131 Priz Webhook (Opsiyonel)", value: settings.smartPlugWebhook || "", onChange: (e) => setSettings({ ...settings, smartPlugWebhook: e.target.value }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.TextField, { label: "GitHub Repo", value: settings.githubRepo || "", onChange: (e) => setSettings({ ...settings, githubRepo: e.target.value }) }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", onClick: async () => {
                                        const saved = await saveSettings(settings);
                                        setSettings(saved);
                                        notify("Cloud Rig", "Ayarlar kaydedildi.");
                                        await refresh();
                                    }, children: "Ayarlar\u0131 Kaydet" }) })] }))] })] }));
}
var index = definePlugin(() => {
    let reg = null;
    try {
        const appsApi = window.SteamClient?.Apps;
        if (appsApi?.RegisterForGameActionEnd) {
            reg = appsApi.RegisterForGameActionEnd(() => {
                setTimeout(() => {
                    notifyGameClosed()
                        .then((res) => {
                        if (res && ((res.pulled || 0) > 0 || (res.pushed || 0) > 0)) {
                            notify("Bulut Kayıt", res.message || "Oyun kaydı eşitlendi.");
                        }
                        else if (res && (res.conflicts || 0) > 0) {
                            notify("Bulut Kayıt Çakışması", "Hangi kaydın kalacağını Cloud Rig'den seçin.");
                        }
                    })
                        .catch(() => { });
                }, 3000);
            });
        }
    }
    catch {
        // ignore if SteamClient hook is unavailable
    }
    return {
        name: "Cloud Rig",
        titleView: SP_JSX.jsx("div", { children: "Cloud Rig" }),
        content: SP_JSX.jsx(Content, {}),
        icon: SP_JSX.jsx(FaCloud, {}),
        onDismount() {
            try {
                reg?.unregister?.();
            }
            catch {
                // ignore
            }
        },
    };
});

export { index as default };
//# sourceMappingURL=index.js.map
