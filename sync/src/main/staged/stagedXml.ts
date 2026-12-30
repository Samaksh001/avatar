import {
  buildGodownsXml,
  buildBudgetsXml,
  buildCostCategoriesXml,
  buildCostCentresXml,
  buildCurrenciesXml,
  buildLedgerGroupsXml,
  buildLedgersXml,
  buildPriceLevelsXml,
  buildPurchaseOrdersXml,
  buildSalesOrdersXml,
  buildSalesVouchersXml,
  buildStockCategoriesXml,
  buildStockGroupsXml,
  buildStockItemsXml,
  buildStockSummaryXml,
  buildTrialBalanceXml,
  buildUnitsXml,
  buildVoucherTypesXml
} from "../entities/entityXml";

export type FetchDepth = "INDEX" | "BASIC" | "FULL";

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

// Every request gets its own TDL collection name.
let requestCounter = 0;
function uniqueCollectionName(logicalName: string): string {
  requestCounter += 1;
  return `${logicalName}_${Date.now().toString(36)}${requestCounter.toString(36)}`;
}

function collectionEnvelope(logicalName: string, body: string, companyName: string, fromDate?: string, toDate?: string, extraTdl = ""): string {
  const collectionName = uniqueCollectionName(logicalName);
  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER><VERSION>1</VERSION><TALLYREQUEST>EXPORT</TALLYREQUEST><TYPE>COLLECTION</TYPE><ID>${escapeXml(collectionName)}</ID></HEADER>
  <BODY><DESC>
    <STATICVARIABLES>
      <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      <SVCURRENTCOMPANY>${escapeXml(companyName)}</SVCURRENTCOMPANY>
      ${fromDate ? `<SVFROMDATE TYPE="DATE">${escapeXml(fromDate)}</SVFROMDATE>` : ""}
      ${toDate ? `<SVTODATE TYPE="DATE">${escapeXml(toDate)}</SVTODATE>` : ""}
    </STATICVARIABLES>
    <TDL>
      <TDLMESSAGE>
        <COLLECTION NAME="${escapeXml(collectionName)}" ISMODIFY="No" ISFIXED="No" ISINITIALIZE="No" ISOPTION="No" ISINTERNAL="No">${body}</COLLECTION>
        ${extraTdl}
      </TDLMESSAGE>
    </TDL>
  </DESC></BODY>
</ENVELOPE>`;
}

const LEDGER_FULL_FETCH = [
  "GUID",
  "NAME",
  "PARENT",
  "MAILINGNAME",
  "ADDRESS",
  "ADDRESS.LIST",
  "OPENINGBALANCE",
  "CLOSINGBALANCE",
  "PARTYGSTIN",
  "GSTIN",
  "GSTREGISTRATIONNUMBER",
  "BILLCREDITPERIOD",
  "LEDGERMOBILE",
  "LEDMOBILE",
  "LEDGERPHONE",
  "PHONE",
  "LEDGERCOUNTRYISCODE",
  "COUNTRYOFRESIDENCE",
  "COUNTRYNAME",
  "STATENAME",
  "PRIORSTATENAME",
  "ISDELETED",
  "ALTERID",
  "MASTERID",
  "EMAIL",
  "LEDGSTREGDETAILS.LIST",
  "LEDMAILINGDETAILS.LIST",
  "PINCODE",
  "PRICELEVEL",
  "CREDITLIMIT",
  "CREDITPERIOD",
  "DESCRIPTION",
  "LASTVOUCHERDATE",
  "ORIGINALNAME",
  "LANGUAGENAME.LIST",
  "NAME.LIST"
].join(",");

const STOCK_ITEM_FULL_FETCH = [
  "NAME",
  "ORIGINALNAME",
  "LANGUAGENAME.LIST",
  "NAME.LIST",
  "PARENT",
  "CATEGORY",
  "GUID",
  "GSTAPPLICABLE",
  "GSTDETAILS.LIST",
  "MRPDETAILS.LIST",
  "ALTERID",
  "MASTERID",
  "BASEUNITS",
  "ISDELETED",
  "HSNDETAILS.LIST",
  "FULLPRICELIST.LIST",
  "PRICELEVELLIST.LIST",
  "RATE",
  "OPENINGBALANCE",
  "OPENINGRATE",
  "OPENINGVALUE",
  "CLOSINGBALANCE",
  "CLOSINGVALUE",
  "DESCRIPTION",
  "STATEWISEDETAILS.LIST",
  "RATEDETAILS.LIST",
  "GSTRATEDUTYHEAD",
  "GSTRATE",
  "HSNCODE",
  "MRPRATEDETAILS.LIST",
  "MRPRATE",
  "FULLPRICELIST.LIST",
  "STANDARDPRICELIST",
  "STANDARDCOSTLIST",
  "DENOMINATOR",
  "ADDITIONALUNITS",
  "BASEUNITS"
].join(",");

const VOUCHER_FULL_FETCH = [
  "ACTION",
  "VOUCHERNUMBER",
  "ADDRESS",
  "DATE",
  "ISCANCELLED",
  "PARTYNAME",
  "PARTYLEDGERNAME",
  "PARTYGSTIN",
  "CONSIGNEEGSTIN",
  "CONSIGNEEMAILINGNAME",
  "CONSIGNEEPINCODE",
  "CONSIGNEESTATENAME",
  "COUNTRYOFRESIDENCE",
  "CONSIGNEECOUNTRYNAME",
  "PLACEOFSUPPLY",
  "PARTYPINCODE",
  "AMOUNT",
  "VCHSTATUSDATE",
  "EFFECTIVEDATE",
  "ALTERID",
  "MASTERID",
  "ISOPTIONAL",
  "ISDELETED",
  "VOUCHERKEY",
  "VOUCHERRETAINKEY",
  "GUID",
  "REFERENCE",
  "NARRATION",
  "BASICSHIPDOCUMENTNO",
  "BASICFINALDESTINATION",
  "BASICSHIPVESSELNO",
  "EICHECKPOST",
  "BILLOFLADINGNO",
  "BILLOFLADINGDATE",
  "BASICSHIPPEDBY",
  "STOCKITEMNAME",
  "BILLEDQTY",
  "ACTUALQTY",
  "RATE",
  "RATEDETAILS.LIST",
  "GSTRATEDUTYHEAD",
  "GSTREGISTRATION",
  "VOUCHERTYPENAME",
  "CMPGSTREGISTRATIONTYPE",
  "CMPGSTSTATE",
  "NUMBERINGSTYLE",
  "VCHSTATUSTAXUNIT",
  "GSTNATUREOFRETURN",
  "BASICBUYERADDRESS",
  "IRN",
  "IRNACKNO",
  "IRNACKDATE",
  "IRNQRCODE",
  "CMPGSTIN",
  "BASICDUEDATEOFPYMT",
  "BASICORDERTERMS.LIST",
  "DISPATCHFROMADDRESS.LIST",
  "VATDEALERTYPE",
  "STATENAME",
  "BASICBUYERNAME",
  "PARTYMAILINGNAME",
  "BILLTOPLACE",
  "DISPATCHFROMNAME",
  "DISPATCHFROMSTATENAME",
  "DISPATCHFROMPINCODE",
  "DISPATCHFROMPLACE",
  "SHIPTOPLACE",
  "DISPATCHFROMADDRESS",
  "IRNIRPSOURCE",
  "BASICBASEPARTYNAME",
  "FBTPAYMENTTYPE",
  "INVOICEDELNOTES.LIST",
  "BASICSHIPPINGDATE",
  "BASICSHIPDELIVERYNOTE",
  "LEDGERENTRIES.LIST",
  "ALLLEDGERENTRIES",
  "ALLLEDGERENTRIES.LIST",
  "ALLLEDGERENTRIES.BILLALLOCATIONS",
  "ALLLEDGERENTRIES.LIST.BILLALLOCATIONS.LIST",
  "LEDGERENTRIES.LIST.BILLALLOCATIONS.LIST",
  "BILLALLOCATIONS.LIST",
  "ALLINVENTORYENTRIES",
  "ALLINVENTORYENTRIES.LIST",
  "INVENTORYENTRIES.LIST",
  "ACCOUNTINGALLOCATIONS.LIST",
  "BATCHALLOCATIONS.LIST",
  "BATCHALLOCATIONS.LIST/BATCHNAME",
  "BATCHALLOCATIONS.LIST/ORDERNO",
  "GODOWNALLOCATIONS.LIST"
].join(",");

function token(value: string): string {
  return value.replace(/[^A-Za-z0-9]/g, "") || "Any";
}

function voucherTypeFormula(voucherType: string): string {
  return `<SYSTEM TYPE="Formulae" NAME="AvatarVoucherTypeFilter${token(voucherType)}">$VOUCHERTYPENAME = "${escapeXml(voucherType)}"</SYSTEM>`;
}

export function buildLedgerIndexXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope("AvatarLedgerIndex", `<TYPE>Ledger</TYPE><INCLUDEDELETED>Yes</INCLUDEDELETED><FETCH>NAME,GUID,MASTERID,ALTERID,PARENT,ISDELETED,ORIGINALNAME,LANGUAGENAME.LIST,NAME.LIST</FETCH>`, companyName);
}

export function buildStockItemIndexXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope("AvatarStockItemIndex", `<TYPE>STOCKITEM</TYPE><INCLUDEDELETED>Yes</INCLUDEDELETED><FETCH>NAME,ORIGINALNAME,LANGUAGENAME.LIST,NAME.LIST,GUID,MASTERID,ALTERID,PARENT,CATEGORY,BASEUNITS,ISDELETED</FETCH>`, companyName);
}

export function buildLedgerReportBalancesXml(companyName: string, fromDate: string, toDate: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "AvatarLedgerReportBalances",
    `<TYPE>Ledger</TYPE>
     <NATIVEMETHOD>Name</NATIVEMETHOD>
     <NATIVEMETHOD>Guid,Parent,OpeningBalance,ClosingBalance,AlterId</NATIVEMETHOD>`,
    companyName,
    fromDate,
    toDate
  );
}

export function buildStockItemsWithinAlterIdsXml(companyName: string, alterIdStart: number, alterIdEnd: number): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "CUSTOMSTOCKITEMCOL",
    `<TYPE>STOCKITEM</TYPE><INCLUDEDELETED>Yes</INCLUDEDELETED><FETCH>${STOCK_ITEM_FULL_FETCH}</FETCH><FILTER>Masterfilter</FILTER>`,
    companyName,
    undefined,
    undefined,
    `<SYSTEM TYPE="Formulae" NAME="Masterfilter">$ALTERID &gt;= ${alterIdStart} &amp; $ALTERID &lt;= ${alterIdEnd}</SYSTEM>`
  );
}

export function buildLedgersWithinAlterIdsXml(companyName: string, alterIdStart: number, alterIdEnd: number): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "CUSTOMLEDGERCOL",
    `<TYPE>LEDGER</TYPE><INCLUDEDELETED>Yes</INCLUDEDELETED><FETCH>${LEDGER_FULL_FETCH}</FETCH><FILTER>AvatarLedgerAlterRange</FILTER>`,
    companyName,
    undefined,
    undefined,
    `<SYSTEM TYPE="Formulae" NAME="AvatarLedgerAlterRange">$ALTERID &gt;= ${alterIdStart} &amp; $ALTERID &lt;= ${alterIdEnd}</SYSTEM>`
  );
}

export function buildVoucherIndexXml(companyName: string, fromDate: string, toDate: string, voucherType: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  const filterName = `AvatarVoucherTypeFilter${token(voucherType)}`;
  return collectionEnvelope(
    `AvatarVoucherIndex${token(voucherType)}`,
    `<TYPE>Voucher</TYPE><INCLUDEDELETED>Yes</INCLUDEDELETED><FILTER>${filterName}</FILTER><FETCH>DATE,VOUCHERTYPENAME,VOUCHERNUMBER,PARTYLEDGERNAME,GUID,MASTERID,ALTERID,AMOUNT</FETCH>`,
    companyName,
    fromDate,
    toDate,
    voucherTypeFormula(voucherType)
  );
}

export function buildAllVoucherAlterIdListXml(companyName: string, fromDate: string, toDate: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "CUSTOMVOUCHERDATA",
    `<TYPE>VOUCHER</TYPE><INCLUDEDELETED>Yes</INCLUDEDELETED><FETCH>ALTERID</FETCH>`,
    companyName,
    fromDate,
    toDate
  );
}

export function buildVoucherAlterIdListXml(companyName: string, fromDate: string, toDate: string, voucherType: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  const filterName = `AvatarVoucherTypeFilter${token(voucherType)}`;
  return collectionEnvelope(
    `AvatarVoucherAlterIds${token(voucherType)}`,
    `<TYPE>Voucher</TYPE><INCLUDEDELETED>Yes</INCLUDEDELETED><FILTER>${filterName}</FILTER><FETCH>ALTERID</FETCH>`,
    companyName,
    fromDate,
    toDate,
    voucherTypeFormula(voucherType)
  );
}

export function buildAllVouchersWithinAlterIdsXml(companyName: string, alterIdStart: number, alterIdEnd: number, fromDate?: string, toDate?: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "CUSTOMVOUCHERDATA",
    `<TYPE>VOUCHER</TYPE><INCLUDEDELETED>Yes</INCLUDEDELETED><FILTER>AvatarVoucherAlterRange</FILTER><FETCH>${VOUCHER_FULL_FETCH}</FETCH>`,
    companyName,
    fromDate,
    toDate,
    `<SYSTEM TYPE="Formulae" NAME="AvatarVoucherAlterRange">$ALTERID &gt;= ${alterIdStart} &amp; $ALTERID &lt;= ${alterIdEnd}</SYSTEM>`
  );
}

export function buildVouchersWithinAlterIdsXml(companyName: string, alterIdStart: number, alterIdEnd: number, voucherType: string, fromDate?: string, toDate?: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  const filterName = `AvatarVoucherAlterRange${token(voucherType)}`;
  return collectionEnvelope(
    `AvatarVoucherAlterRange${token(voucherType)}`,
    `<TYPE>Voucher</TYPE><INCLUDEDELETED>Yes</INCLUDEDELETED><FILTER>${filterName}</FILTER><FETCH>${VOUCHER_FULL_FETCH}</FETCH>`,
    companyName,
    fromDate,
    toDate,
    `<SYSTEM TYPE="Formulae" NAME="${filterName}">$ALTERID &gt;= ${alterIdStart} &amp; $ALTERID &lt;= ${alterIdEnd} and $VOUCHERTYPENAME = "${escapeXml(voucherType)}"</SYSTEM>`
  );
}

export function buildSalesOrderIndexXml(companyName: string, fromDate: string, toDate: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return buildVoucherIndexXml(companyName, fromDate, toDate, "Sales Order");
}

export function buildStockGroupIndexXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope("StockGroupsCollection", `<TYPE>Stock Group</TYPE><FETCH>NAME,GUID,MASTERID,ALTERID,PARENT</FETCH>`, companyName);
}

export function buildStockCategoryIndexXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return buildStockCategoriesXml(companyName);
}

export function buildUnitsIndexXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return buildUnitsXml(companyName);
}

export function buildGodownIndexXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return buildGodownsXml(companyName);
}

export function buildVoucherTypeIndexXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return buildVoucherTypesXml(companyName);
}

export function buildPriceLevelIndexXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return buildPriceLevelsXml(companyName);
}

export function buildCostCategoryIndexXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return buildCostCategoriesXml(companyName);
}

export function buildCostCentreIndexXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return buildCostCentresXml(companyName);
}

export function buildCurrencyIndexXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return buildCurrenciesXml(companyName);
}

export function buildBudgetIndexXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return buildBudgetsXml(companyName);
}

export function buildLedgerGroupIndexXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "AvatarLedgerGroupIndex",
    `<TYPE>Group</TYPE><FETCH>NAME,GUID,MASTERID,ALTERID,PARENT,PRIMARYGROUP,RESERVEDNAME,ISREVENUE,ISDEEMEDPOSITIVE,AFFECTSGROSSPROFIT,ISADDABLE</FETCH>`,
    companyName
  );
}

export function buildLedgerDeepXml(companyName: string, _alterIdAfter = 0): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return buildLedgersXml(companyName);
}

export function buildLedgersByGroupXml(companyName: string, groupName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    `AvatarLedgersByGroup${token(groupName)}`,
    `<TYPE>Ledger</TYPE><CHILDOF>${escapeXml(groupName)}</CHILDOF><BELONGSTO>Yes</BELONGSTO><FETCH>${LEDGER_FULL_FETCH}</FETCH>`,
    companyName
  );
}

export function buildStockItemDeepXml(companyName: string, _alterIdAfter = 0): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return buildStockItemsXml(companyName);
}

export function buildStockItemsByGroupXml(companyName: string, groupName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    `AvatarStockItemsByGroup${token(groupName)}`,
    `<TYPE>STOCKITEM</TYPE><CHILDOF>${escapeXml(groupName)}</CHILDOF><BELONGSTO>Yes</BELONGSTO><FETCH>${STOCK_ITEM_FULL_FETCH}</FETCH>`,
    companyName
  );
}

export function buildVoucherBasicXml(companyName: string, fromDate: string, toDate: string, voucherType: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return buildVoucherIndexXml(companyName, fromDate, toDate, voucherType);
}

export function buildVoucherFullXml(companyName: string, fromDate: string, toDate: string, voucherType: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  const filterName = `AvatarVoucherTypeFilter${token(voucherType)}`;
  return collectionEnvelope(
    `AvatarVoucherFull${token(voucherType)}`,
    `<TYPE>Voucher</TYPE><INCLUDEDELETED>Yes</INCLUDEDELETED><FILTER>${filterName}</FILTER><FETCH>${VOUCHER_FULL_FETCH}</FETCH>`,
    companyName,
    fromDate,
    toDate,
    voucherTypeFormula(voucherType)
  );
}

export { buildTrialBalanceXml, buildStockSummaryXml, buildSalesOrdersXml, buildPurchaseOrdersXml, buildLedgerGroupsXml, buildStockGroupsXml, buildSalesVouchersXml };

