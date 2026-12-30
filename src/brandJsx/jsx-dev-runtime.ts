import * as Dev from 'react/jsx-dev-runtime';
import { withBrand } from './withBrand';

const { Fragment, jsxDEV: reactJsxDev } = Dev as unknown as { Fragment: symbol; jsxDEV: (...args: unknown[]) => unknown };
export { Fragment };
export const jsxDEV = (type: unknown, props: object, ...rest: unknown[]) => reactJsxDev(type, withBrand(type, props), ...rest);
