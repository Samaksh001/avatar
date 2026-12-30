import { setShopCreditLookup } from './orderManagement.mjs';
import { getRetailerCredit } from './retailer360.mjs';

setShopCreditLookup((firm, retailer) => getRetailerCredit(firm, retailer));
