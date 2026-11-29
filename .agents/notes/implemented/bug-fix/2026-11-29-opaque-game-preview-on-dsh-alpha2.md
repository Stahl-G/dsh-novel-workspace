# Agent Note: DSH 0.2.3-alpha.2 保留同源入口，游戏脚本使用不透明来源

Status: implemented

## Problem

原来的游戏预览把工作台签发的地址换成另一个回环主机名，DSH 0.2.3-alpha.2 会拒绝这次跨站导航。背景见[旧版预览约定](2026-10-19-game-preview-status-and-live-tree.md)。

## Decision

只在这个固定宿主上使用原始插件资源地址，让浏览器正常完成宿主会话校验。游戏文档响应的 CSP 以及工作台 iframe 都不授予 same-origin 权限。保留原来的工作区校验与其它 CSP 限制；此前支持的宿主保留原先的预览来源。没有改 DSH。

## Alternatives considered

不把工作台存储暴露给游戏，也不为生成的代码引入宿主凭据或代理存储。没有独立授权的游戏来源或受限存档服务，不能承诺支持原生 localStorage。

## Consequences

在本地 Web 上能玩不依赖存储的单文件游戏。需要 localStorage 的游戏不能快存或读档；若游戏启动就要求读存储，也不能保证能启动。多文件游戏没有一概验证。

## Verification

`pnpm test:dsh:preview` 通过真实打包、CLI 安装和独立 DSH Web profile，点进两个合成游戏，分别验证输入、换游戏及「快存/快读确实未恢复」。该命令不是完整的原生套件，未把受限存档算作通过。
