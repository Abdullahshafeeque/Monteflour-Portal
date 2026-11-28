import Link from 'next/link';
import { notFound } from 'next/navigation';
import { supabaseAdmin } from '@/lib/supabaseServer';
import { updateCoupon } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function EditCouponPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { error?: string };
}) {
  const supabase = supabaseAdmin();

  const { data: coupon } = await supabase
    .from('coupons')
    .select('*')
    .eq('id', params.id)
    .maybeSingle();

  if (!coupon) return notFound();

  const { data: influencers } = await supabase
    .from('influencers')
    .select('id, name, email')
    .order('name', { ascending: true });

  const used = Number(coupon.used_count || 0);

  return (
    <main className="admin-main">
      <div style={{ marginBottom: '1rem' }}>
        <Link href="/admin/coupons" className="back-link">&larr; Back to Coupons</Link>
      </div>

      <div className="admin-card">
        <h3>Edit Coupon: {coupon.code}</h3>

        {searchParams.error && <div className="error">{searchParams.error}</div>}

        <form action={updateCoupon} className="coupon-form">
          <input type="hidden" name="id" value={coupon.id} />

          <div className="form-row">
            <div>
              <label>Code</label>
              <input name="code" defaultValue={coupon.code} required readOnly={used > 0} />
              {used > 0 && (
                <small style={{ color: 'var(--muted)' }}>
                  Locked: this code has been used {used} time(s). Renaming it would break past order tracking.
                </small>
              )}
            </div>
            <div>
              <label>Type</label>
              <select name="discount_type" defaultValue={coupon.discount_type}>
                <option value="percent">Percent (%)</option>
                <option value="flat">Flat (₹)</option>
              </select>
            </div>
            <div>
              <label>Value</label>
              <input type="number" step="0.01" name="discount_value" defaultValue={coupon.discount_value} required />
            </div>
          </div>

          <div className="form-row">
            <div>
              <label>Max uses (blank = unlimited)</label>
              <input type="number" name="max_uses" defaultValue={coupon.max_uses ?? ''} />
            </div>
            <div>
              <label>Min order amount (₹)</label>
              <input type="number" step="0.01" name="min_order_amount" defaultValue={coupon.min_order_amount} />
            </div>
            <div>
              <label>Expiry date (blank = never)</label>
              <input type="date" name="expires_at" defaultValue={coupon.expires_at || ''} />
            </div>
          </div>

          <div className="form-row">
            <div>
              <label>Linked influencer</label>
              <select name="influencer_id" defaultValue={coupon.influencer_id || ''}>
                <option value="">— Not linked to anyone —</option>
                {(influencers || []).map((inf: any) => (
                  <option key={inf.id} value={inf.id}>{inf.name} ({inf.email})</option>
                ))}
              </select>
              <small style={{ color: 'var(--muted)' }}>
                Linking or unlinking also changes which influencer gets credit for ALL past orders that used this code.
              </small>
            </div>
            <div>
              <label>Status</label>
              <label style={{ textTransform: 'none', fontWeight: 600, display: 'flex', gap: '.5rem', alignItems: 'center' }}>
                <input type="checkbox" name="active" defaultChecked={coupon.active} style={{ width: 'auto' }} />
                Active (customers can use it)
              </label>
            </div>
          </div>

          <button type="submit" className="btn-submit">Save Changes</button>
        </form>
      </div>
    </main>
  );
}