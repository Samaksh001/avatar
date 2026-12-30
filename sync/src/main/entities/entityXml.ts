export type EntityName =
  | "companies"
  | "ledger_groups"
  | "ledgers"
  | "stock_groups"
  | "stock_categories"
  | "units"
  | "godowns"
  | "voucher_types"
  | "price_levels"
  | "cost_categories"
  | "cost_centres"
  | "currencies"
  | "budgets"
  | "stock_items"
  | "ledger_report_balances"
  | "receivables"
  | "payables"
  | "vouchers"
  | "voucher_items"
  | "bill_references"
  | "stock_batches"
  | "trial_balance"
  | "stock_summary"
  | "sales_orders"
  | "purchase_orders"
  | "purchase_order_items";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function staticVariables(companyName?: string, fromDate?: string, toDate?: string): string {
  return `
    <STATICVARIABLES>
      <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      ${companyName ? `<SVCURRENTCOMPANY>${escapeXml(companyName)}</SVCURRENTCOMPANY>` : ""}
      ${fromDate ? `<SVFROMDATE TYPE="DATE">${escapeXml(fromDate)}</SVFROMDATE>` : ""}
      ${toDate ? `<SVTODATE TYPE="DATE">${escapeXml(toDate)}</SVTODATE>` : ""}
    </STATICVARIABLES>`;
}

// Every request gets its own TDL collection name -- see the full account in
// staged/stagedXml.ts. One definition Tally dislikes wedges that collection
// name for the rest of the session, and a fixed name means the wedge is
// permanent. Nothing downstream matches on the name; responses are matched on
// the object type.
let requestCounter = 0;
function uniqueCollectionName(logicalName: string): string {
  requestCounter += 1;
  return `${logicalName}_${Date.now().toString(36)}${requestCounter.toString(36)}`;
}
function collectionEnvelope(logicalName: string, collectionBody: string, companyName?: string, fromDate?: string, toDate?: string): string {
  const collectionName = uniqueCollectionName(logicalName);
  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>EXPORT</TALLYREQUEST>
    <TYPE>COLLECTION</TYPE>
    <ID>${escapeXml(collectionName)}</ID>
  </HEADER>
  <BODY>
    <DESC>
      ${staticVariables(companyName, fromDate, toDate)}
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME="${escapeXml(collectionName)}" ISMODIFY="No" ISFIXED="No" ISINITIALIZE="No" ISOPTION="No" ISINTERNAL="No">
            ${collectionBody}
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

function reportEnvelope(reportName: string, companyName: string, fromDate?: string, toDate?: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Data</TYPE>
    <ID>${escapeXml(reportName)}</ID>
  </HEADER>
  <BODY>
    <DESC>
      ${staticVariables(companyName, fromDate, toDate)}
    </DESC>
  </BODY>
</ENVELOPE>`;
}

export function buildCompaniesXml(): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope("AvatarCompanies", `<TYPE>Company</TYPE><FETCH>NAME,GUID,MASTERID,ALTERID</FETCH>`);
}

export function buildLedgersXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "AvatarLedgers",
    `<TYPE>Ledger</TYPE>
     <INCLUDEDELETED>Yes</INCLUDEDELETED>
     <FETCH>GUID,NAME,ORIGINALNAME,LANGUAGENAME.LIST,NAME.LIST,PARENT,MAILINGNAME,ADDRESS,ADDRESS.LIST,OPENINGBALANCE,CLOSINGBALANCE,PARTYGSTIN,GSTIN,GSTREGISTRATIONNUMBER,BILLCREDITPERIOD,LEDGERMOBILE,LEDMOBILE,LEDGERPHONE,PHONE,LEDGERCOUNTRYISCODE,COUNTRYOFRESIDENCE,COUNTRYNAME,STATENAME,PRIORSTATENAME,ISDELETED,ALTERID,MASTERID,EMAIL,LEDGSTREGDETAILS.LIST,LEDMAILINGDETAILS.LIST,PINCODE,PRICELEVEL,CREDITLIMIT,CREDITPERIOD,DESCRIPTION,LASTVOUCHERDATE</FETCH>`,
    companyName
  );
}

export function buildLedgerGroupsXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "AvatarLedgerGroups",
    `<TYPE>Group</TYPE><FETCH>NAME,PARENT,PRIMARYGROUP,RESERVEDNAME,ISREVENUE,ISDEEMEDPOSITIVE,AFFECTSGROSSPROFIT,ISADDABLE,GUID,MASTERID,ALTERID</FETCH>`,
    companyName
  );
}

export function buildStockItemsXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "AvatarStockItems",
    `<TYPE>STOCKITEM</TYPE>
     <INCLUDEDELETED>Yes</INCLUDEDELETED>
     <FETCH>NAME,ORIGINALNAME,LANGUAGENAME.LIST,NAME.LIST,PARENT,CATEGORY,GUID,MASTERID,GSTAPPLICABLE,GSTDETAILS.LIST,ALTERID,MRPDETAILS.LIST,BASEUNITS,ISDELETED,HSNDETAILS.LIST,FULLPRICELIST.LIST,PRICELEVELLIST.LIST,RATE,OPENINGBALANCE,OPENINGRATE,OPENINGVALUE,CLOSINGBALANCE,CLOSINGVALUE,DESCRIPTION,STATEWISEDETAILS.LIST,RATEDETAILS.LIST,GSTRATEDUTYHEAD,GSTRATE,HSNCODE,MRPRATEDETAILS.LIST,MRPRATE,FULLPRICELIST.LIST,STANDARDPRICELIST,STANDARDCOSTLIST,DENOMINATOR,ADDITIONALUNITS,BASEUNITS</FETCH>`,
    companyName
  );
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

export function buildStockGroupsXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope("AvatarStockGroups", `<TYPE>Stock Group</TYPE><FETCH>NAME,PARENT,GUID,MASTERID,ALTERID</FETCH>`, companyName);
}

export function buildStockCategoriesXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope("AvatarStockCategories", `<TYPE>Stock Category</TYPE><FETCH>NAME,PARENT,GUID,MASTERID,ALTERID</FETCH>`, companyName);
}

export function buildUnitsXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope("AvatarUnits", `<TYPE>Unit</TYPE><FETCH>NAME,SYMBOL,FORMALNAME,GUID,MASTERID,ALTERID</FETCH>`, companyName);
}

export function buildGodownsXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope("AvatarGodowns", `<TYPE>Godown</TYPE><FETCH>NAME,PARENT,GUID,MASTERID,ALTERID,ADDRESS,ADDRESS.LIST,PINCODE,STATENAME,COUNTRYNAME</FETCH>`, companyName);
}

export function buildVoucherTypesXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope("AvatarVoucherTypes", `<TYPE>Voucher Type</TYPE><FETCH>NAME,PARENT,GUID,MASTERID,ALTERID,NUMBERINGMETHOD,ISCANCELLED,ISDELETED</FETCH>`, companyName);
}

export function buildPriceLevelsXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope("AvatarPriceLevels", `<TYPE>Price Level</TYPE><FETCH>NAME,GUID,MASTERID,ALTERID</FETCH>`, companyName);
}

export function buildCostCategoriesXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope("AvatarCostCategories", `<TYPE>Cost Category</TYPE><FETCH>NAME,GUID,MASTERID,ALTERID,ALLOCATEDIN,REVENUELEDFOROPBAL</FETCH>`, companyName);
}

export function buildCostCentresXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope("AvatarCostCentres", `<TYPE>Cost Centre</TYPE><FETCH>NAME,PARENT,CATEGORY,GUID,MASTERID,ALTERID</FETCH>`, companyName);
}

export function buildCurrenciesXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope("AvatarCurrencies", `<TYPE>Currency</TYPE><FETCH>NAME,MAILINGNAME,ORIGINALNAME,FORMALNAME,DECIMALPLACES,ISSYMBOLSUFFIXED,GUID,MASTERID,ALTERID</FETCH>`, companyName);
}

export function buildBudgetsXml(companyName: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope("AvatarBudgets", `<TYPE>Budget</TYPE><FETCH>NAME,PARENT,PERIOD,GUID,MASTERID,ALTERID,BUDGETOFLEDGER.LIST,BUDGETOFGROUP.LIST,BUDGETOFCC.LIST</FETCH>`, companyName);
}

export function buildSalesVouchersXml(companyName: string, fromDate: string, toDate: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "AvatarSalesVouchers",
    `<TYPE>Voucher</TYPE><INCLUDEDELETED>Yes</INCLUDEDELETED>
     <FETCH>DATE,VOUCHERTYPENAME,VOUCHERNUMBER,PARTYLEDGERNAME,ALTERID,MASTERID,GUID,NARRATION,AMOUNT,ISOPTIONAL,ISCANCELLED,ALLLEDGERENTRIES.LIST,LEDGERENTRIES.LIST,BILLALLOCATIONS.LIST,INVENTORYENTRIES.LIST,ALLINVENTORYENTRIES.LIST,ACCOUNTINGALLOCATIONS.LIST,BATCHALLOCATIONS.LIST,GODOWNALLOCATIONS.LIST,ORDERNO,REFERENCE,BASICORDERREF</FETCH>`,
    companyName,
    fromDate,
    toDate
  );
}

export function buildTrialBalanceXml(companyName: string, fromDate: string, toDate: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return reportEnvelope("Trial Balance", companyName, fromDate, toDate);
}

export function buildStockSummaryXml(companyName: string, fromDate?: string, toDate?: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "AvatarStockSummarySnapshot",
    `<TYPE>STOCKITEM</TYPE>
     <INCLUDEDELETED>Yes</INCLUDEDELETED>
     <FETCH>NAME,PARENT,GUID,MASTERID,ALTERID,BASEUNITS,OPENINGBALANCE,OPENINGVALUE,CLOSINGBALANCE,CLOSINGVALUE,RATE,OPENINGRATE</FETCH>`,
    companyName,
    fromDate,
    toDate
  );
}

export function buildSalesOrdersXml(companyName: string, fromDate: string, toDate: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "AvatarSalesOrders",
    `<TYPE>Voucher</TYPE>
     <FETCH>DATE,VOUCHERTYPENAME,VOUCHERNUMBER,PARTYLEDGERNAME,ALTERID,MASTERID,GUID,NARRATION,AMOUNT,INVENTORYENTRIES.LIST,ALLINVENTORYENTRIES.LIST,ORDERNO,REFERENCE,BASICORDERREF</FETCH>`,
    companyName,
    fromDate,
    toDate
  );
}

export function buildPurchaseOrdersXml(companyName: string, fromDate: string, toDate: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "AvatarPurchaseOrders",
    `<TYPE>Voucher</TYPE><INCLUDEDELETED>Yes</INCLUDEDELETED>
     <FETCH>DATE,VOUCHERTYPENAME,VOUCHERNUMBER,PARTYLEDGERNAME,ALTERID,MASTERID,GUID,NARRATION,AMOUNT,ISOPTIONAL,ISCANCELLED,INVENTORYENTRIES.LIST,ALLINVENTORYENTRIES.LIST,BATCHALLOCATIONS.LIST,GODOWNALLOCATIONS.LIST,ORDERNO,REFERENCE,BASICORDERREF</FETCH>`,
    companyName,
    fromDate,
    toDate
  );
}

export function buildVoucherItemsXml(companyName: string, fromDate: string, toDate: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return buildSalesVouchersXml(companyName, fromDate, toDate);
}

