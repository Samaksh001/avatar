function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function staticVariables(companyName?: string, fromDate?: string, toDate?: string): string {
  const company = companyName ? `<SVCURRENTCOMPANY>${escapeXml(companyName)}</SVCURRENTCOMPANY>` : "";
  const from = fromDate ? `<SVFROMDATE TYPE="DATE">${escapeXml(fromDate)}</SVFROMDATE>` : "";
  const to = toDate ? `<SVTODATE TYPE="DATE">${escapeXml(toDate)}</SVTODATE>` : "";

  return `
    <STATICVARIABLES>
      <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      ${company}
      ${from}
      ${to}
    </STATICVARIABLES>`;
}

type MasterRequestOptions = {
  limit?: number;
};

function safeLimit(limit?: number): number {
  const parsed = Number(limit);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(1, Math.min(500, Math.floor(parsed)));
}

function maxTag(limit?: number): string {
  const safe = safeLimit(limit);
  return safe ? `<MAX>${safe}</MAX>` : "";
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
function collectionEnvelope(logicalName: string, collectionBody: string, companyName?: string, fromDate?: string, toDate?: string, extraTdl = ""): string {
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
          <COLLECTION NAME="${escapeXml(collectionName)}" ISMODIFY="No">
            ${collectionBody}
          </COLLECTION>
          ${extraTdl}
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>`;
}

export function companiesXmlRequest(): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "List of Companies",
    `
      <TYPE>Company</TYPE>
      <NATIVEMETHOD>Name</NATIVEMETHOD>
      <NATIVEMETHOD>GUID</NATIVEMETHOD>
      <NATIVEMETHOD>AltVchID</NATIVEMETHOD>
      <NATIVEMETHOD>AltMstID</NATIVEMETHOD>
    `
  );
}

export function companyPeriodXmlRequest(companyName: string): string {
  return activeCompanyXmlRequest(companyName);
}

export function activeCompanyXmlRequest(companyName?: string): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  const filterName = uniqueCollectionName("ActiveCompFilt");
  return collectionEnvelope(
    "CUSTOMCOMPANYCOL",
    `
      <TYPE>Company</TYPE>
      <NATIVEMETHOD>Name</NATIVEMETHOD>
      <NATIVEMETHOD>GUID</NATIVEMETHOD>
      <NATIVEMETHOD>BOOKSFROM</NATIVEMETHOD>
      <NATIVEMETHOD>STARTINGFROM</NATIVEMETHOD>
      <NATIVEMETHOD>COMPANYNUMBER</NATIVEMETHOD>
      <NATIVEMETHOD>ENDINGAT</NATIVEMETHOD>
      <FILTERS>${escapeXml(filterName)}</FILTERS>
    `,
    companyName,
    undefined,
    undefined,
    `<SYSTEM TYPE="Formulae" NAME="${escapeXml(filterName)}">$Name = ##SVCURRENTCOMPANY</SYSTEM>`
  );
}

export function ledgersXmlRequest(companyName: string, options: MasterRequestOptions = {}): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "AvatarSyncLedgers",
    `
      <TYPE>Ledger</TYPE>
      <FETCH>*,ORIGINALNAME,LANGUAGENAME.LIST,NAME.LIST</FETCH>
      ${maxTag(options.limit)}
    `,
    companyName
  );
}

export function ledgerGroupsXmlRequest(companyName: string, options: MasterRequestOptions = {}): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "AvatarSyncLedgerGroups",
    `
      <TYPE>Group</TYPE>
      <FETCH>*,ORIGINALNAME,LANGUAGENAME.LIST,NAME.LIST</FETCH>
      ${maxTag(options.limit)}
    `,
    companyName
  );
}

export function ledgersByGroupXmlRequest(companyName: string, groupName: string, options: MasterRequestOptions = {}): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    `AvatarSyncLedgers_${groupName.replace(/[^A-Za-z0-9]/g, "") || "Group"}`,
    `
      <TYPE>Ledger</TYPE>
      <CHILDOF>${escapeXml(groupName)}</CHILDOF>
      <BELONGSTO>Yes</BELONGSTO>
      <FETCH>*</FETCH>
      ${maxTag(options.limit)}
    `,
    companyName
  );
}

export function stockItemsXmlRequest(companyName: string, options: MasterRequestOptions = {}): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "AvatarSyncStockItems",
    `
      <TYPE>STOCKITEM</TYPE>
      <FETCH>NAME,ORIGINALNAME,LANGUAGENAME.LIST,NAME.LIST,PARENT,GUID,GSTAPPLICABLE,GSTDETAILS.LIST,ALTERID,MRPDETAILS.LIST,BASEUNITS,ISDELETED,HSNDETAILS.LIST,FULLPRICELIST.LIST,PRICELEVELLIST.LIST,RATE,OPENINGBALANCE,OPENINGRATE,OPENINGVALUE,STATEWISEDETAILS.LIST,RATEDETAILS.LIST,GSTRATEDUTYHEAD,GSTRATE,HSNCODE,MRPRATEDETAILS.LIST,MRPRATE,FULLPRICELIST.LIST,STANDARDPRICELIST,STANDARDCOSTLIST,DENOMINATOR,ADDITIONALUNITS,BASEUNITS</FETCH>
      ${maxTag(options.limit)}
    `,
    companyName
  );
}

export function vouchersXmlRequest(companyName: string, fromDate?: string, toDate?: string, limit?: number): string {
  // READ ONLY REQUEST — DO NOT MODIFY TALLY DATA
  return collectionEnvelope(
    "AvatarSyncVouchers",
    `
      <TYPE>Voucher</TYPE>
      <FETCH>*</FETCH>
      ${maxTag(limit)}
    `,
    companyName,
    fromDate,
    toDate
  );
}
