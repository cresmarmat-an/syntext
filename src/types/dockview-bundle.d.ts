/*
    dockview-core's ES module build ships without its stylesheet; the UMD bundle carries the
    same API and injects the stylesheet itself, so Syntext imports that file. Same exports.
*/
declare module "dockview-core/dist/dockview-core.js" {
    export * from "dockview-core";
}
