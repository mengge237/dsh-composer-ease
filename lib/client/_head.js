// dsh-composer-ease —— 浏览器半边：键位层 + 补全弹层。
// 宿主模块图里的 bundle，无第三方依赖；交互参照 VS Code（MIT，未复制源码，出处见 THIRD-PARTY.md）。
// 补全：本文词 + 语言词表（lib/words.js）；触发 '/'、'@'、标识符 2 字起自动弹；Tab 接受、Esc 关。
window.__ModuleLoader__.load({
  id: 'dsh-composer-ease',
  factory: function (require) {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

