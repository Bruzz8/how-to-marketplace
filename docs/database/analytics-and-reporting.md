# Analytics and Business Intelligence

## 1. Purpose

HOW TO? must provide reliable, actionable analytics for YB TECH COMPANY, creators and authorized operational personnel.

Analytics must be calculated from genuine database records and must never use fabricated or decorative figures.

## 2. Administrative Analytics

The administration dashboard should provide:

### Business performance
- Gross sales.
- Net sales after refunds.
- Platform commission revenue.
- Creator earnings.
- Payment processing costs.
- Refund totals.
- Chargeback totals.
- Outstanding creator liabilities.

### Sales performance
- Number of orders.
- Successful purchases.
- Failed payments.
- Pending payments.
- Conversion rates.
- Average order value.
- Sales trends over time.

### Catalogue performance
- Total published tutorials.
- New releases.
- Best-selling tutorials.
- Free versus paid purchases.
- Product views.
- Product conversion rates.
- Category performance.

### Creator performance
- Total registered creators.
- Approved and pending creators.
- Active creators.
- Creator sales rankings.
- Creator earnings.
- Product approval rates.
- Creator payout performance.

### International performance
- Sales by country.
- Orders by currency.
- Customer geographical distribution.
- Revenue by country.
- Currency-aware reporting.

## 3. Creator Analytics

Creators should only access analytics relating to their own products and financial records.

Their dashboard should show:

- Total product sales.
- Gross sales.
- Creator earnings.
- Platform commission deductions.
- Refund adjustments.
- Pending earnings.
- Available earnings.
- Reserved earnings.
- Paid earnings.
- Product views.
- Conversion rates.
- Best-performing tutorials.
- Sales trends.
- Payout history.

Financial figures must agree with the internal financial ledger.

## 4. Customer Analytics

The platform may measure:

- Product views.
- Purchase activity.
- Reading progress.
- Popular categories.
- Customer engagement.
- Repeat purchases.

Analytics must respect privacy requirements and avoid unnecessary collection of personal information.

## 5. Time-Based Reporting

Support reporting periods such as:

- Today.
- Yesterday.
- Last 7 days.
- Last 30 days.
- Last 90 days.
- This month.
- Last month.
- This year.
- Custom date range.

Date boundaries should use clearly defined timezones.

Store event timestamps consistently, preferably in UTC, and convert them for presentation.

## 6. Financial Reporting Rules

Financial analytics must distinguish:

- Gross product sales.
- Discounts.
- Refunds.
- Chargebacks.
- Payment processing fees.
- Platform commission.
- Creator earnings.
- Payouts.
- Outstanding creator liabilities.

Never add different currencies together without an explicit and documented conversion method.

Historical reporting should preserve original transaction currencies and amounts.

Exchange rates used for consolidated reporting must be recorded with their source and effective date.

## 7. Recommended Data Structures

Analytics should primarily use existing transactional records.

Potential additional structures:

- product_view_events
- analytics_events
- daily_platform_metrics
- daily_product_metrics
- daily_creator_metrics
- currency_exchange_rates

Aggregated reporting tables may be introduced when data volume makes direct queries inefficient.

Aggregates must be reproducible from authoritative source records.

## 8. Event Tracking

Track meaningful events such as:

- Product viewed.
- Checkout initiated.
- Payment completed.
- Tutorial access granted.
- Lesson opened.
- Tutorial completed.
- Product reviewed.
- Creator product submitted.
- Product approved.
- Withdrawal requested.
- Payout completed.

Events should have timestamps and appropriate entity references.

Avoid collecting sensitive information unnecessarily.

## 9. Dashboard Visualization

Visualizations should communicate real business performance.

Useful visualizations include:

- Revenue trends over time.
- Sales growth.
- Category performance.
- Geographic sales distribution.
- Product conversion funnels.
- Creator performance comparisons.
- Payment success and failure trends.
- Creator earnings and payout trends.

Every chart must have a clear metric, time range and source.

Support accessible labels, responsive layouts and useful empty states.

## 10. Performance and Accuracy

- Use indexed database queries.
- Apply pagination to large reports.
- Cache suitable aggregated results.
- Refresh metrics according to their business importance.
- Avoid blocking payment transactions with analytics processing.
- Use reliable background processing for event aggregation.
- Define how late-arriving or corrected events affect reports.

Financial analytics must reconcile with transactional and ledger records.

## 11. Access Control

- Administrators access platform-wide metrics according to permissions.
- Creators access only their own performance data.
- Customers must not access private platform analytics.
- Sensitive financial reports require appropriate authorization.

All analytics endpoints must enforce access control on the backend.

## 12. Architectural Principles

- Transactional records remain the source of truth.
- Financial reporting must reconcile with the ledger.
- Currency conversion must be explicit.
- Analytics must not fabricate missing values.
- Event collection must respect privacy.
- Aggregated data must be traceable to source records.
- Reporting must scale as the marketplace grows.
