// Typed lint reads .ts files without Vue support, so it needs a type for a .vue import.
// vue-tsc ignores this and reads the real component.
declare module "*.vue" {
    import type { DefineComponent } from "vue";

    const component: DefineComponent;
    export default component;
}
