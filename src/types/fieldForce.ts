
export interface AttendanceRow {
  id: number; user_id: number; user_name: string | null; salesman: string | null; firm: string | null;
  date: string; check_in_time: string | null; check_out_time: string | null; resumed_at?: string | null;
  check_in_lat: number | null; check_in_lng: number | null; check_out_lat: number | null; check_out_lng: number | null;
  total_minutes: number; day_status: string; late_minutes: number; early_checkout_minutes: number; note: string | null;
  from_visits?: number;
  created_at: string; updated_at: string;
}

export interface DayVisit { id: number; firm: string; shop: string; city: string; timeIn: string | null; timeOut: string | null; minutes: number | null; order: boolean; reason: string; note: string; flag: string }
export interface DayPerson {
  key: string; userId: number | null; name: string; company?: string; status: 'present' | 'orders' | 'office' | 'off' | 'absent' | 'unmarked';
  fromVisits: boolean; noLogin: boolean; inTime: string | null; outTime: string | null; minutes: number; lastShopLeft: string | null;
  lateMinutes: number; earlyMinutes: number; inLat: number | null; inLng: number | null; outLat: number | null; outLng: number | null; note: string;
  city: string; otherCities: string[]; cityFrom: string; fareTown: string; shops: number; visits: number; orders: number; list: DayVisit[];
  ta?: number; hotel?: number; da?: number; total?: number; fare?: '' | 'no-list' | 'not-listed';
}
export interface AttendanceDay {
  date: string; dow: string; today: boolean; people: DayPerson[];
  totals: { present: number; fromVisits: number; unmarked: number; absent: number; off: number; visits: number; orders: number; ta?: number; hotel?: number; da?: number; total?: number };
}
export interface AttendanceDays { ok: boolean; from: string; to: string; today: string; seePay: boolean; booksLoading?: boolean; days: AttendanceDay[] }

export interface VisitRow {
  id: number; firm: string; retailer_ledger_name: string; salesman: string | null; user_id: number | null; user_name: string | null;
  visit_date: string; time_in: string | null; time_out: string | null; duration_minutes: number | null;
  lat: number | null; lng: number | null; distance_from_retailer_m: number | null;
  order_created: number; order_said?: number | null; order_ref: string | null; no_order_reason: string | null; long_visit_reason: string | null;
  note: string | null; photo_path: string | null; review_flag: string | null; review_status: string;
  reviewed_by?: string | null; reviewed_at?: string | null; review_note?: string | null;
  created_at: string; updated_at: string;
}

export interface FieldForceOverview {
  cards: Record<string, number>;
  bySalesman: { salesman: string; visits: number; productive: number; flagged: number; productivePct: number; avgMinutes: number }[];
  noOrderReasons: { label: string; value: number }[];
}

export interface VisitReasons { short: string[]; long: string[] }

export interface TodayShopRow {
  id: string; firm: string; ledgerName: string; route: string; reason: string; rank: number;
  outstanding: number; lastBillDate: string | null; lastVisitDate: string | null;
  daysSinceVisit: number | null; daysSinceBill: number | null; visitedToday: boolean;
}
export interface TodayShopsResponse { day: string; total?: number; rows: TodayShopRow[]; shops?: number; note?: string }

export interface FieldForceSettings {
  id: number; min_visit_minutes: number; long_visit_minutes: number; instant_order_minutes: number;
  max_distance_m: number; work_start: string; work_end: string; updated_at: string;
}

export interface EndVisitResponse {
  ok: boolean; error?: string; requireReason?: 'short' | 'long'; reasons?: string[]; visit?: VisitRow;
}
