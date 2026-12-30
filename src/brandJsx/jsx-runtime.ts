import { Fragment, jsx as reactJsx, jsxs as reactJsxs } from 'react/jsx-runtime';
import { withBrand } from './withBrand';

export { Fragment };
export const jsx: typeof reactJsx = (type, props, key) => reactJsx(type, withBrand(type, props), key);
export const jsxs: typeof reactJsxs = (type, props, key) => reactJsxs(type, withBrand(type, props), key);
