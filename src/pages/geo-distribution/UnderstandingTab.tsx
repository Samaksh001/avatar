import React, { useMemo, useState } from 'react';
import { SearchBox } from '../../components/filters/Filters';
import { FormulaPanel } from '../geo-market/GeoComponents';
import { IconChevron } from '../../components/ui/Icons';

interface NavTarget { id: string; label: string }
interface ConceptEntry {
  id: string;
  title: string;
  oneLiner: string;
  usedIn: string[];
  why: string;
  howItHelps: string;
  formula?: string;
  howToRead?: string;
  howToManipulate: string;
  navTargets?: NavTarget[];
}
interface ConceptSection {
  id: string;
  title: string;
  entries: ConceptEntry[];
}

const SECTIONS: ConceptSection[] = [
  {
    id: 'address',
    title: '1. Address Resolution, Confidence & Manual Overrides',
    entries: [
      {
        id: 'address-resolution',
        title: 'Address Resolution (City / District / State)',
        oneLiner: "Every ledger's city/district/state is derived from its Tally address text, not typed in by hand.",
        usedIn: ['India Market Map', 'City Intelligence', 'District Intelligence', 'Territory Dashboard', 'Address Diagnostics'],
        why: 'Tally ledgers have no city/district/state fields — only a free-text address, a mailing name, and a GSTIN. To put a single retailer on a map or group sales by city, that text has to be parsed into a real place.',
        howItHelps: 'Lets you see sales geographically — which cities, districts and states are strong, weak or completely unserved — without anyone manually tagging thousands of ledgers by hand.',
        formula: 'Resolution priority, highest confidence first: (1) Manual override — always wins. (2) City name found inside the ADDRESS text → High confidence. (3) City name found inside the ledger / mailing NAME → Medium. (4) District name found inside the ADDRESS text → Medium. (5) District name found inside the ledger NAME → Low. (6) State only, from the GSTIN state code or a state field → Low. (7) Ledger-group / route-name clue → Low. (8) Nothing matches → Unknown.',
        howToRead: "A retailer's Confidence badge tells you which rule fired. High means it was found directly in the address — trust it. Low or Unknown means it was a weak guess or nothing at all — don't base an expansion decision on an Unknown city alone.",
        howToManipulate: "Open Address Diagnostics, click any unresolved ledger in the 'Top Unresolved Ledgers' table, and set its city/district/state right there — that manual override always wins over every automatic rule above, permanently.",
        navTargets: [{ id: 'diagnostics', label: 'Open Address Diagnostics →' }],
      },
      {
        id: 'confidence',
        title: 'Confidence Level (High / Medium / Low / Unknown)',
        oneLiner: 'A label on every resolved location showing how sure the system is, not how correct the address itself is.',
        usedIn: ['India Market Map', 'Address Diagnostics', 'Territory Dashboard'],
        why: "Two ledgers can both resolve to 'Mumbai' but one came straight from the address text and one came from a guessed ledger-group route — those are not equally trustworthy, and pretending otherwise would hide bad data.",
        howItHelps: 'Lets you triage: fix High-sales Unknown/Low-confidence ledgers first (Address Diagnostics already sorts by this), and treat Low-confidence markets on the map with appropriate skepticism.',
        formula: 'Directly inherited from whichever address-resolution rule fired — see Address Resolution above for the exact priority order and which confidence each rule produces.',
        howToManipulate: 'Add a manual override (or a town alias) for that ledger — once a manual override exists it always reports as resolved-by-override and is no longer a guess.',
      },
      {
        id: 'overrides-aliases',
        title: 'Address Overrides & Alias Manager',
        oneLiner: 'Two tools for permanently correcting address resolution — overrides fix one ledger, aliases fix one town spelling for every ledger that uses it.',
        usedIn: ['Address Overrides', 'Address Diagnostics'],
        why: 'Automatic parsing will always miss some ledgers — a customer with no address text, an unusually spelled town, a new locality not yet in the India location master. Someone has to be able to correct these by hand, permanently.',
        howItHelps: "Every override and alias is stored in avatar_meta.db — separate from the Tally-synced data — so it survives every future Tally re-sync. You only ever fix a given ledger or town spelling once.",
        formula: "n/a — this is admin data, not a calculation. An Override pins one specific ledger to an exact city/district/state, beating every automatic rule. An Alias teaches the parser a new spelling or synonym for a real town so every ledger using that spelling — current and future — resolves correctly without a one-off override per ledger.",
        howToRead: "Address Diagnostics' 'Common Unrecognized Words' list and 'Top Unresolved Ledgers by Avatar Sales' table are where to find what's worth fixing: a word that recurs often is a candidate alias (fixes many ledgers at once); a single high-sales unresolved ledger is worth a direct override even if its wording is one-off.",
        howToManipulate: "Click any row in Diagnostics' unresolved-ledgers table to set its location inline. For a town-spelling issue shared by many ledgers, add it once as an Alias in Address Overrides instead of overriding each ledger separately.",
        navTargets: [{ id: 'diagnostics', label: 'Open Address Diagnostics →' }, { id: 'overrides', label: 'Open Address Overrides →' }],
      },
    ],
  },
  {
    id: 'category',
    title: '2. Category, Classification & Product (SKU) Distribution',
    entries: [
      {
        id: 'avatar-vs-wholesale',
        title: 'Avatar vs Wholesale Classification',
        oneLiner: 'Every sale line is tagged Avatar or Wholesale before any scoring happens.',
        usedIn: ['Every Geo Distribution tab'],
        why: "Distribution intelligence is fundamentally about how much of a shop's basket is Avatar vs other (wholesale) brands — that split has to be decided first, per item, before anything else can be computed.",
        howItHelps: "Separates 'are we present at all' (Avatar sales) from 'how much business are we missing at this exact shop' (wholesale sales there) — the gap between the two is the conversion opportunity used throughout the module.",
        formula: 'A line is classified Avatar if its Tally root stock group is literally "Avatar", OR if Product Intelligence has separately classified that exact product as Avatar (this covers items mis-grouped in Tally). Everything else is Wholesale.',
        howToManipulate: 'If a real Avatar product is showing as Wholesale, correct its classification in Product Intelligence (not here) — Geo Distribution always reads whatever Product Intelligence and Tally\'s root group say.',
      },
      {
        id: 'catkey',
        title: "Category Key (catKey) — why Parent Stock Group, not Tally's stock_category",
        oneLiner: 'The product family used for Width, Depth and Range-Keeper math is the parent stock group, not the stock_category field.',
        usedIn: ['Retailer Depth & Width', 'Territory Dashboard', 'Wholesale → Avatar'],
        why: 'Tally has an actual stock_category field meant for exactly this, but in this data it is almost always set to "Not Applicable" — using it would make nearly every retailer look like they only buy one category.',
        howItHelps: "parentStockGroup (a product's parent group in the stock-group tree — e.g. BATTEN SERIES, PANEL, FLOOD LIGHT, Avatar Cable) is actually populated and meaningful in this data, so Depth numbers reflect reality instead of a data-entry gap.",
        formula: "catKey = parentStockGroup, or category if that's blank, or '(Uncategorized)' if both are blank.",
        howToRead: "Wherever you see 'category' in Geo Distribution — Avatar Category Count, Wholesale Category Count, 'categories bought' in depth — it means distinct catKey values (parent stock groups), not Tally's stock_category field.",
        howToManipulate: "To change how a product is categorized for this purpose, fix its Parent Stock Group in Tally — it will flow through on the next sync. There is no override table for this; it always follows Tally's own group tree.",
      },
      {
        id: 'sku-distribution',
        title: 'Product (SKU) Distribution Row — citiesSoldIn / absentHighValueCities',
        oneLiner: "Per-product geography: how many cities a specific SKU sells in, and which of your best cities it's still completely missing from.",
        usedIn: ['Product Distribution'],
        why: "Aggregate numbers hide single-product gaps — a category can look fine overall while one specific high-value SKU is simply absent from your three biggest cities.",
        howItHelps: 'Turns "push this product more" into a concrete list of named cities where it currently has zero presence, ranked to the cities that matter most.',
        formula: "citiesSoldIn / districtsSoldIn / retailersBuying = distinct count of cities, districts and retailers with ≥1 sale of this exact product. The top cities (ranked by total Avatar sales, all products) are computed once; absentHighValueCities = the top 5 of those cities where this product has zero sales — but only listed at all if the product's Product-Intelligence status still allows pushing it (Do Not Push / Complaint Issue products show no absent-city list, since pushing them anywhere is not the goal).",
        howToRead: "strongestCity / weakestCity are this product's own best and worst city by its own sales — not a comparison to other products.",
        howToManipulate: 'Same lever as Product Status below — if a product should be expandable but is gated, the fix is in Product Intelligence. Otherwise this is a direct readout of where the product has and hasn\'t sold.',
      },
    ],
  },
  {
    id: 'pi-status',
    title: '3. Product Intelligence Status & the Push Gate',
    entries: [
      {
        id: 'push-gate',
        title: 'Product Status & the Push Gate (pushAllowed)',
        oneLiner: 'Every Avatar product carries one or more Product Intelligence statuses, which decide whether the engine is allowed to recommend it at all.',
        usedIn: ['Cross-Sell / Upsell', 'PI Suggestions', 'Opportunity Engine', 'Product Distribution'],
        why: "An algorithm that recommends pushing a product with a live complaint, or one flagged Do Not Push, would actively hurt the business. The gate exists so scoring can never override a real operational flag.",
        howItHelps: 'Lets the sales team trust every suggestion the engine makes — nothing flagged Complaint Issue or Do Not Push is ever surfaced as something to sell more of, no matter how good its score looks.',
        formula: "No status set → 'Unknown' (warn). Do Not Push or Complaint Issue present → 'No' (block). Product Issue present → 'Limited' (caution). Cost Issue present → 'Careful' (caution). Dead Stock present → 'Liquidation only' (caution). Range Keeper, High Potential, Priority Push, New Launch or Selling, with nothing worse present → 'Yes' (ok).",
        howToRead: 'The Push tag (green / amber / red) on any row is this gate\'s output, not a sales number — amber/red rows are excluded from suggestions even when their opportunity score is high.',
        howToManipulate: 'Statuses are set in Product Intelligence, not here — update a product\'s status there (e.g. clear a resolved Complaint Issue) and every gated report in Geo Distribution updates automatically on next load.',
        navTargets: [{ id: 'suggestions', label: 'Open PI Suggestions →' }],
      },
      {
        id: 'strategic-priority',
        title: 'Strategic Priority Weight (feeds Opportunity Score)',
        oneLiner: "A product's status also sets a 0.3–1.0 'how much do we want to push this' weight that feeds directly into the Opportunity Score.",
        usedIn: ['Opportunity Engine', 'Territory Dashboard'],
        why: "Two products can both be 'allowed' to sell, but the business cares more about getting a New Launch or Priority Push item into more shops than an old, already-everywhere Selling item — this weight encodes that priority inside the scoring.",
        howItHelps: 'Tilts the Opportunity Score toward the products and markets that matter most strategically right now, instead of just whatever already sells the most.',
        formula: 'High Potential or Priority Push → 1.0. New Launch → 0.8. Range Keeper → 0.6. Selling → 0.5. Anything else → 0.3.',
        howToManipulate: "Same lever as the Push Gate — change the product's status in Product Intelligence (e.g. mark it Priority Push) and its strategic-priority weight, and every Opportunity Score that includes it, updates accordingly.",
      },
    ],
  },
  {
    id: 'market-fit',
    title: '4. Market Fit Score & Strong / Average / Weak',
    entries: [
      {
        id: 'market-fit-score',
        title: 'Market Fit Score & Strong / Average / Weak classification',
        oneLiner: 'A 0–100 score for how well Avatar is doing in a market, used to rank markets relative to each other as Strong, Average or Weak.',
        usedIn: ['City Intelligence', 'District Intelligence', 'Territory Dashboard', 'India Market Map'],
        why: "Raw sales rupees alone can't tell you if a small town is actually a great market (high penetration, strong repeat buying) or a big town that's quietly underperforming for its size.",
        howItHelps: 'Surfaces markets worth protecting (Strong) versus ones that need direct attention (Weak), instead of just sorting every list by total sales.',
        formula: 'Score = salesScore + retailerScore + repeatScore + growthScore − statusPenalty, clamped 0–100. salesScore = (this market\'s Avatar sales ÷ the highest Avatar sales of any market in view) × 35. retailerScore = (retailers buying Avatar here ÷ the most retailers buying Avatar anywhere in view) × 25. repeatScore = repeat-purchase rate × 20. growthScore = 10 if there is no prior-period data to compare, otherwise clamp((growth% + 50) ÷ 100) × 20. statusPenalty = 40 if any product sold here is flagged block-severity (Do Not Push / Complaint Issue), 15 if caution-severity, else 0.',
        howToRead: 'Strong / Average / Weak is NOT a fixed score cutoff — it is relative to whatever is currently in view (firm + date range). The top ~30% of markets by score are Strong, the bottom ~30% are Weak, the middle is Average. Changing the firm filter or date range can reclassify a market even though its own numbers didn\'t change, because the comparison set changed.',
        howToManipulate: 'You can\'t edit the score directly — move the inputs: grow Avatar sales or retailer count in that market, encourage repeat purchases, or resolve a Complaint Issue / Do Not Push product to remove the penalty.',
        navTargets: [{ id: 'cities', label: 'Open City Intelligence →' }],
      },
    ],
  },
  {
    id: 'opportunity',
    title: '5. Opportunity Score',
    entries: [
      {
        id: 'opportunity-score',
        title: 'Opportunity Score',
        oneLiner: 'A 0–100 score ranking where the biggest unrealized Avatar upside is — a high score means a big addressable gap, not necessarily big current sales.',
        usedIn: ['Opportunity Engine', 'Territory Dashboard', 'India Market Map', 'Wholesale → Avatar'],
        why: 'Sales teams have limited time — this exists to point them at the highest-leverage gaps first, instead of working a list alphabetically or by raw sales.',
        howItHelps: 'Combines retailer reach, category demand, how under-served the market still is, growth direction, and product/salesman priority into one rankable number, with hard penalties for anything flagged risky.',
        formula: 'Opportunity Score = 30%×(active retailer base) + 20%×(category demand) + 15%×(Avatar underpenetration) + 15%×(growth trend) + 10%×(product strategic priority) + 10%×(salesman performance) − penalties for Complaint Issue (−25), Product Issue (−15), Do Not Push (−30), weak repeat purchase (−10).',
        howToRead: 'A high score with low current Avatar sales is the textbook case — lots of retailers, lots of category demand, but Avatar barely there yet. A high score on a market that\'s already Strong is telling you to defend and expand further, not "start from zero".',
        howToManipulate: 'The inputs are retailer reach, category demand, penetration, growth, product status and salesman sales — the way to move this number is operational (open new retailers, push the right product, resolve a flagged status), not a setting you toggle.',
        navTargets: [{ id: 'opportunity', label: 'Open Opportunity Engine →' }],
      },
    ],
  },
  {
    id: 'risk',
    title: '6. Risk Score',
    entries: [
      {
        id: 'risk-score',
        title: 'Risk Score',
        oneLiner: 'A 0–100 score flagging markets carrying real operational risk — complaints, do-not-push items, dead stock — weighted by how much real sales is riding on it.',
        usedIn: ['Territory Dashboard', 'India Market Map', 'City Intelligence', 'District Intelligence'],
        why: 'A market can look great on sales alone while quietly carrying a live complaint or a cost-issue product — this exists so risk doesn\'t hide behind a big revenue number.',
        howItHelps: 'Lets you catch a problem market before it becomes a bigger complaint or a wasted push, by ranking on risk independently of how much money is involved.',
        formula: 'Starts at 0 and adds: +35 if any Complaint Issue product sold here, +25 if any Product Issue product, +30 if any Do Not Push product, +15 if any Cost Issue product, +10 if any Dead Stock product. If any of those fired, a "sales concentration amplifier" of up to +20 is added, scaled by how large this market\'s Avatar sales are relative to the largest market in view — the same issue is worse when it\'s happening somewhere big. Capped at 100.',
        howToRead: 'Risk Score and Opportunity Score are independent — a market can be both high-opportunity and high-risk (worth pursuing, but fix the flagged product status first).',
        howToManipulate: 'Resolve the underlying Product Intelligence status (clear the Complaint Issue once it\'s actually resolved, etc.) — the score is a direct readout of which flags are currently true for products sold in that market, not an editable setting.',
        navTargets: [{ id: 'territory', label: 'Open Territory Dashboard →' }],
      },
    ],
  },
  {
    id: 'width-depth',
    title: '7. Width % (Penetration) & Avg Depth',
    entries: [
      {
        id: 'width-depth-score',
        title: 'Width % (Penetration) & Avg Depth',
        oneLiner: 'Width = what fraction of the shops in a market buy any Avatar product. Depth = how many different Avatar categories the average buying shop takes.',
        usedIn: ['Retailer Depth & Width', 'Territory Dashboard', 'India Market Map (metric toggle)'],
        why: "Sales value alone can't distinguish 'we're in every shop but they only take one item' from 'we're in half the shops but they take our whole range' — those are different problems needing different fixes.",
        howItHelps: 'Width tells the team where to open new accounts (low width = lots of untapped shops). Depth tells them where to cross-sell into existing accounts (low depth = shops only buying 1 category that could buy more).',
        formula: 'Width % = (retailers in this market who bought ≥1 Avatar product ÷ total active retailers in this market who bought anything, Avatar or wholesale) × 100. Avg Depth = average, across only the retailers who bought Avatar, of how many distinct Avatar categories (catKey) each one bought.',
        howToRead: 'Width and Depth are reported per market AND per retailer (Retailer Depth & Width tab). A retailer\'s own Depth Score also folds in product count, repeat buying, Range Keeper coverage and Avatar-vs-total share — see Retailer Depth Score below for that fuller formula.',
        howToManipulate: 'Open new Avatar accounts in a market to raise Width; cross-sell additional categories into existing Avatar buyers to raise Depth. Both numbers move only from real sales — there is no override.',
        navTargets: [{ id: 'depth', label: 'Open Retailer Depth & Width →' }],
      },
    ],
  },
  {
    id: 'range-keeper',
    title: '8. Range Keeper Presence %',
    entries: [
      {
        id: 'range-keeper-presence',
        title: 'Range Keeper Presence %',
        oneLiner: "What fraction of a market's existing Avatar buyers also carry at least one Range Keeper (core-range) product.",
        usedIn: ['Range Keeper Presence', 'Territory Dashboard'],
        why: 'Range Keeper products are the core range every Avatar retailer is expected to stock — this measures a basic distribution-discipline gap, separate from total revenue.',
        howItHelps: 'A market can have great sales from one hit product yet have almost no Range Keeper presence — that\'s a fragile market that loses everything if that one product stalls. This metric flags that before it becomes a problem.',
        formula: 'Range Presence % = (retailers buying this Range Keeper product ÷ eligible active Avatar retailers in that market) × 100. At market level it is (retailers buying ANY Range Keeper product ÷ retailers buying any Avatar product in that market) × 100.',
        howToRead: 'Low Range Keeper presence with high total sales means revenue concentrated in non-core items — good but fragile. High presence is the goal for every mature market.',
        howToManipulate: 'Get existing Avatar buyers to add a Range Keeper item to their basket — the Range Keeper Presence tab lists exactly which buyers are missing which Range Keeper product. This is a sales-execution lever, not a configurable number.',
        navTargets: [{ id: 'rangeKeeper', label: 'Open Range Keeper Presence →' }],
      },
    ],
  },
  {
    id: 'retailer-depth',
    title: '9. Retailer Depth Score, Wholesale Dependency & Classification',
    entries: [
      {
        id: 'retailer-depth-score',
        title: 'Retailer Depth Score, Wholesale Dependency Score & Classification',
        oneLiner: 'Per-retailer scoring of how deep they are into Avatar versus how dependent they still are on wholesale brands.',
        usedIn: ['Retailer Depth & Width'],
        why: 'Two retailers with identical total sales can be in completely different states — one nearly all-Avatar, one almost all-wholesale with a token Avatar order. Treating them the same would waste sales effort.',
        howItHelps: 'Sorts every retailer into a clear next action: convert (currently wholesale-only), cross-sell (shallow), protect & upsell (deep), or maintain (already carries the full core range).',
        formula: 'Depth Score (0–100) = (categories bought ÷ 5, capped at 1) × 35 + (distinct products bought ÷ 8, capped at 1) × 15 + (repeat-purchase rate, vouchers ÷ 3 capped at 1) × 15 + (Range Keeper products bought ÷ min(4, total Range Keeper products that exist), capped at 1) × 20 + (Avatar sales share of this retailer\'s total sales) × 15. Wholesale Dependency Score = (wholesale sales ÷ total sales) × 100. Classification: "Conversion Opportunity" if they buy wholesale but zero Avatar; "No Avatar" if they buy neither; "Range Keeper Complete" if they\'ve bought every Range Keeper product that exists; "Wholesale Heavy" if over 70% of spend is wholesale; "High Depth" if ≥4 categories; "Medium Depth" if 2–3; else "Low Depth".',
        howToRead: 'The highlighted opportunityFlag rows are Conversion Opportunity, Wholesale Heavy, or Low Depth retailers who have any wholesale spend at all — these are the highest-value sales-visit targets.',
        howToManipulate: 'Nothing to configure — this is a live readout of each retailer\'s actual purchase pattern. The Recommendation column on each row already states a concrete next action for that retailer.',
        navTargets: [{ id: 'depth', label: 'Open Retailer Depth & Width →' }],
      },
    ],
  },
  {
    id: 'growth',
    title: '10. Growth % & Trend',
    entries: [
      {
        id: 'growth-trend',
        title: 'Growth % & Trend',
        oneLiner: "How a market's or retailer's Avatar sales this period compare to the immediately preceding period of equal length.",
        usedIn: ['Territory Dashboard', 'India Market Map', 'City Intelligence', 'District Intelligence'],
        why: 'A snapshot of current sales says nothing about direction — a market can have modest sales but be accelerating fast, or large sales that are quietly shrinking.',
        howItHelps: 'Feeds the Trend tag (Rising / Stable / Declining / New) so a falling market gets attention before its absolute numbers look bad, and a rising one gets reinforced.',
        formula: 'Growth % = ((current period Avatar sales − previous period Avatar sales) ÷ previous period sales) × 100, where the previous period is automatically the same number of days immediately before the current date range. If there were no prior-period sales at all, Growth % is left undefined ("New") rather than an infinite or undefined percentage. Trend = "New" if undefined, "Rising" if growth > 5%, "Declining" if growth < −5%, otherwise "Stable".',
        howToRead: 'Trend depends entirely on the date range you\'ve selected — a "Declining" tag over the last 7 days and over the last 6 months can mean very different things. Always check the active date range before reacting to a trend tag.',
        howToManipulate: 'Not configurable — it is a direct comparison of two real sales periods.',
      },
    ],
  },
  {
    id: 'frontier',
    title: '11. Expansion Frontier',
    entries: [
      {
        id: 'expansion-frontier',
        title: 'Expansion Frontier',
        oneLiner: 'Finds real towns/localities near an already-active market that currently have zero Avatar retailers — candidate next markets to enter.',
        usedIn: ['India Market Map (Expansion Frontier toggle)'],
        why: 'Deciding where to expand next is usually a guess. This grounds it in actual geography: places close to where you already sell, that you haven\'t reached yet.',
        howItHelps: 'Turns "where should we open next" into a ranked, distance-sorted list instead of a guess — nearest, easiest-to-reach untapped towns first.',
        formula: 'For every location in the India location master with zero active retailers, compute the straight-line (haversine) distance in km to every market that DOES have active retailers, and keep it only if the nearest active market is within the search radius (default 35 km, adjustable on the map). Sorted by distance, nearest first.',
        howToRead: 'These are physically close, not necessarily similar — always sanity-check town size and demand before treating a frontier point as a guaranteed next win.',
        howToManipulate: 'Widen or narrow the radius control on the map to cast the net further or tighter. The underlying location master (which towns exist, their lat/lng) comes from the India location master plus your Alias Manager entries — adding a missing town there makes it eligible to appear as a frontier point.',
        navTargets: [{ id: 'map', label: 'Open India Market Map →' }],
      },
    ],
  },
  {
    id: 'w2s',
    title: '12. Wholesale → Avatar Category Mapping',
    entries: [
      {
        id: 'wholesale-to-avatar',
        title: 'Wholesale → Avatar Category Mapping',
        oneLiner: "Finds retailers buying a wholesale-brand category that Avatar doesn't appear to have an equivalent for in their basket — and lets you register the real Avatar equivalent.",
        usedIn: ['Wholesale → Avatar'],
        why: 'Every wholesale rupee a retailer spends on a category Avatar could supply is a conversion target — but the system has to know which Avatar category actually corresponds to a wholesale category name before it can detect that.',
        howItHelps: 'Surfaces specific, named conversion targets (retailer + wholesale category + how much they spend on it) instead of a vague "sell more" instruction, and the mapping tool lets you fix cases the automatic matching gets wrong.',
        formula: 'For each retailer, for each wholesale category they buy (≥ ₹1,000 in the period, to filter out noise): if an admin-registered mapping exists for that wholesale category, use it; otherwise fall back to matching by shared keyword — the first significant word of the category name (e.g. both starting "Cable…"), ignoring words like "Avatar", "Not", "Applicable". If the retailer already buys a Avatar category that matches, it\'s skipped (not a gap). Opportunity Score = up to 60 points scaled by how large this wholesale spend is relative to the biggest wholesale-category spend seen, +20 if the retailer already buys some Avatar (warmer lead) or +40 if they buy none yet (cold but high-value if it lands).',
        howToRead: "The amber 'Register Avatar equivalents' banner at the top of this tab counts wholesale categories with NO mapping at all (manual or keyword) — these are completely invisible to the opportunity list below until mapped. A row showing '(no mapped Avatar equivalent)' means the same thing for that specific retailer/category pair.",
        howToManipulate: "Open the banner, select any number of unmapped wholesale categories (already sorted by sales, biggest gaps first), choose the real Avatar category they should map to, and register them in one click. A manual mapping you register always wins over the automatic keyword match, and can be removed any time from the 'Registered Mappings' list if it was wrong.",
        navTargets: [{ id: 'w2s', label: 'Open Wholesale → Avatar →' }],
      },
    ],
  },
  {
    id: 'salesperson',
    title: '13. Salesperson Territory Scoring',
    entries: [
      {
        id: 'salesperson-scoring',
        title: 'Salesperson Territory Scoring',
        oneLiner: 'The exact same market scoring used everywhere else, just grouped by salesman instead of by city/district/state.',
        usedIn: ['Salesperson Intelligence'],
        why: 'A salesman\'s assigned retailers ARE a market, in the same sense a city is — so rather than invent a separate formula, the engine reuses the one market-aggregation function and groups by salesman as the "market".',
        howItHelps: 'Lets you compare salesmen on the identical Width %, Avg Depth, Range Keeper Presence, Opportunity Score and Risk Score used for geography, plus coverage counts (distinct cities/districts they sell into) and their specific risk-flagged products.',
        formula: 'Same formulas as Width % & Avg Depth, Range Keeper Presence %, Opportunity Score and Risk Score above — see those entries. cityCoverage / districtCoverage are simply the count of distinct cities / districts that salesman has any sale in.',
        howToManipulate: 'No separate lever — improving a salesman\'s score means the same operational actions as improving a market\'s score (open accounts, cross-sell categories, resolve flagged products), just focused on that salesman\'s own retailer list.',
        navTargets: [{ id: 'salesperson', label: 'Open Salesperson Intelligence →' }],
      },
    ],
  },
];

export default function UnderstandingTab({ onNavigate }: { onNavigate?: (tabId: string) => void }) {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const filtered = useMemo(() => {
    if (!search.trim()) return SECTIONS;
    const q = search.toLowerCase();
    const hit = (e: ConceptEntry) => e.title.toLowerCase().includes(q) || e.oneLiner.toLowerCase().includes(q)
      || e.why.toLowerCase().includes(q) || e.howItHelps.toLowerCase().includes(q) || (e.formula || '').toLowerCase().includes(q);
    return SECTIONS.map((sec) => ({ ...sec, entries: sec.entries.filter(hit) })).filter((sec) => sec.entries.length > 0);
  }, [search]);

  const expandAll = () => setOpen(new Set(SECTIONS.flatMap((s) => s.entries.map((e) => e.id))));
  const collapseAll = () => setOpen(new Set());

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/20 px-4 py-3 text-sm text-blue-800 dark:text-blue-300">
        Every score, badge and label used across Geo Distribution Intelligence, explained in one place: why it exists, where it's used,
        how it helps the business, the exact formula behind it, how to read it, and how to influence it. Nothing below is invented —
        each formula is the literal calculation in the engine code.
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button className="btn-ghost text-xs" onClick={expandAll}>Expand all</button>
          <button className="btn-ghost text-xs" onClick={collapseAll}>Collapse all</button>
        </div>
        <div className="w-72"><SearchBox value={search} onChange={setSearch} placeholder="Search a concept, e.g. risk, depth, catKey…" /></div>
      </div>

      {filtered.length === 0 && <p className="text-sm text-[var(--text-4)]">No concept matches "{search}".</p>}

      {filtered.map((section) => (
        <div key={section.id}>
          <p className="label mb-2">{section.title}</p>
          <div className="space-y-2">
            {section.entries.map((entry) => (
              <ConceptCard key={entry.id} entry={entry} isOpen={open.has(entry.id)} onToggle={() => toggle(entry.id)} onNavigate={onNavigate} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function ConceptCard({ entry, isOpen, onToggle, onNavigate }: { entry: ConceptEntry; isOpen: boolean; onToggle: () => void; onNavigate?: (tabId: string) => void }) {
  return (
    <div className="card overflow-hidden">
      <button onClick={onToggle} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left">
        <div>
          <p className="text-sm font-semibold text-[var(--text)]">{entry.title}</p>
          <p className="mt-0.5 text-xs text-[var(--text-3)]">{entry.oneLiner}</p>
        </div>
        <IconChevron className={`shrink-0 text-[var(--text-4)] transition-transform ${isOpen ? 'rotate-90' : ''}`} />
      </button>
      {isOpen && (
        <div className="space-y-3 border-t border-[var(--border)] px-4 pb-4 pt-3">
          <div className="flex flex-wrap gap-1.5">
            {entry.usedIn.map((u) => <span key={u} className="chip bg-[var(--surface-3)] text-[10px] text-[var(--text-2)]">{u}</span>)}
          </div>
          <InfoBlock label="Why we use it" text={entry.why} />
          <InfoBlock label="How it helps the business" text={entry.howItHelps} />
          {entry.formula && <FormulaPanel formula={entry.formula} />}
          {entry.howToRead && <InfoBlock label="How to read it" text={entry.howToRead} />}
          <InfoBlock label="How to manipulate / influence it" text={entry.howToManipulate} />
          {entry.navTargets && entry.navTargets.length > 0 && onNavigate && (
            <div className="flex flex-wrap gap-2 pt-1">
              {entry.navTargets.map((nt) => (
                <button key={nt.id} className="btn-outline text-xs" onClick={() => onNavigate(nt.id)}>{nt.label}</button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function InfoBlock({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-4)]">{label}</p>
      <p className="text-sm leading-relaxed text-[var(--text-2)]">{text}</p>
    </div>
  );
}
