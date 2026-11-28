'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { supabaseAdmin } from '@/lib/supabaseServer';
import { requireAdmin } from '@/lib/requireAdmin';

const COUPON_CODE_RE = /^[A-Z0-9_-]{3,30}$/;

export async function addCoupon(formData: FormData) {
  await requireAdmin();
  const code = String(formData.get('code') || '').trim().toUpperCase();
  const discount_type = formData.get('discount_type') === 'flat' ? 'flat' : 'percent';
  const discount_value = Number(formData.get('discount_value') || 0);
  const maxUsesRaw = String(formData.get('max_uses') || '').trim();
  const max_uses = maxUsesRaw ? parseInt(maxUsesRaw) : null;
  const min_order_amount = Number(formData.get('min_order_amount') || 0);
  const expiresRaw = String(formData.get('expires_at') || '').trim();
  const expires_at = expiresRaw || null;

  if (!COUPON_CODE_RE.test(code)) return;
  if (!Number.isFinite(discount_value) || discount_value <= 0) return;
  if (discount_type === 'percent' && discount_value > 100) return;
  if (max_uses !== null && (!Number.isInteger(max_uses) || max_uses < 1)) return;
  if (!Number.isFinite(min_order_amount) || min_order_amount < 0) return;

  const supabase = supabaseAdmin();
  await supabase.from('coupons').insert({
    code,
    discount_type,
    discount_value,
    max_uses,
    min_order_amount,
    expires_at,
    active: true,
  });
  revalidatePath('/admin/coupons');
}

export async function toggleCoupon(id: number, active: boolean) {
  await requireAdmin();
  const supabase = supabaseAdmin();
  await supabase.from('coupons').update({ active: !active }).eq('id', id);
  revalidatePath('/admin/coupons');
}

export async function deleteCoupon(id: number) {
  await requireAdmin();
  const supabase = supabaseAdmin();
  const { data: coupon } = await supabase
    .from('coupons')
    .select('used_count')
    .eq('id', id)
    .maybeSingle();
  // A coupon that has been used must stay, otherwise past orders lose their link.
  if (!coupon || coupon.used_count > 0) return;
  await supabase.from('coupons').delete().eq('id', id);
  revalidatePath('/admin/coupons');
}

export async function updateCoupon(formData: FormData) {
  await requireAdmin();
  const id = Number(formData.get('id'));
  if (!Number.isInteger(id) || id <= 0) redirect('/admin/coupons');

  function fail(msg: string): never {
    redirect(`/admin/coupons/${id}?error=${encodeURIComponent(msg)}`);
  }

  const supabase = supabaseAdmin();
  const { data: existing } = await supabase
    .from('coupons')
    .select('id, code, used_count')
    .eq('id', id)
    .maybeSingle();
  if (!existing) redirect('/admin/coupons');

  // The code can only be renamed if nobody has used it yet. Past orders store the
  // code as text, so renaming a used code would break influencer commission tracking.
  let code = existing.code as string;
  if (existing.used_count === 0) {
    code = String(formData.get('code') || '').trim().toUpperCase();
    if (!COUPON_CODE_RE.test(code)) fail('Code must be 3-30 characters: letters, numbers, - or _ only.');
  }

  const discount_type = formData.get('discount_type') === 'flat' ? 'flat' : 'percent';
  const discount_value = Number(formData.get('discount_value'));
  if (!Number.isFinite(discount_value) || discount_value <= 0) fail('Discount value must be more than 0.');
  if (discount_type === 'percent' && discount_value > 100) fail('A percent discount cannot be more than 100.');

  const maxUsesRaw = String(formData.get('max_uses') || '').trim();
  const max_uses = maxUsesRaw ? parseInt(maxUsesRaw) : null;
  if (max_uses !== null && (!Number.isInteger(max_uses) || max_uses < 1)) fail('Max uses must be a whole number of 1 or more.');

  const min_order_amount = Number(formData.get('min_order_amount') || 0);
  if (!Number.isFinite(min_order_amount) || min_order_amount < 0) fail('Minimum order cannot be negative.');

  const expiresRaw = String(formData.get('expires_at') || '').trim();
  const expires_at = expiresRaw || null;
  const active = formData.get('active') === 'on';

  const influencerRaw = String(formData.get('influencer_id') || '').trim();
  let influencer_id: string | null = null;
  if (influencerRaw) {
    const { data: inf } = await supabase
      .from('influencers')
      .select('id')
      .eq('id', influencerRaw)
      .maybeSingle();
    if (!inf) fail('That influencer does not exist.');
    influencer_id = influencerRaw;
  }

  const { error } = await supabase
    .from('coupons')
    .update({ code, discount_type, discount_value, max_uses, min_order_amount, expires_at, active, influencer_id })
    .eq('id', id);

  if (error) {
    fail(error.code === '23505' ? `The code "${code}" already exists.` : error.message);
  }

  revalidatePath('/admin/coupons');
  revalidatePath('/admin/influencers');
  redirect('/admin/coupons');
}

export async function deleteInfluencer(id: string) {
  await requireAdmin();
  const supabase = supabaseAdmin();

  // Detach their coupon(s) rather than deleting the coupon itself,
  // so past orders that used the coupon code still make sense.
  await supabase.from('coupons').update({ influencer_id: null }).eq('influencer_id', id);

  // Snapshot their name/email onto any payout requests before the row disappears,
  // so payout history still reads clearly after deletion.
  const { data: influencer } = await supabase
    .from('influencers')
    .select('name, email')
    .eq('id', id)
    .maybeSingle();

  if (influencer) {
    await supabase
      .from('payout_requests')
      .update({
        influencer_id: null,
        influencer_name_snapshot: influencer.name,
        influencer_email_snapshot: influencer.email,
      })
      .eq('influencer_id', id);
  }

  // Delete the influencer profile row first — it references the auth user, so it has to
  // go before the auth user can be deleted.
  await supabase.from('influencers').delete().eq('id', id);

  // Delete their auth login so they can no longer sign in. Log (don't block) if this fails —
  // the influencer is already removed from your list either way at this point.
  const { error: authDeleteError } = await supabase.auth.admin.deleteUser(id);
  if (authDeleteError) {
    console.error('Failed to delete influencer auth user:', authDeleteError.message);
  }

  revalidatePath('/admin/influencers');
}

export async function upsertShippingRule(formData: FormData) {
  await requireAdmin();
  const state = String(formData.get('state') || '').trim();
  const shipping_fee = Number(formData.get('shipping_fee') || 0);
  const free_shipping_above = Number(formData.get('free_shipping_above') || 0);

  if (!state) return;

  const supabase = supabaseAdmin();
  await supabase.from('shipping_rules').upsert(
    { state, shipping_fee, free_shipping_above },
    { onConflict: 'state' }
  );
  revalidatePath('/admin/shipping');
}

export async function deleteShippingRule(id: number) {
  await requireAdmin();
  const supabase = supabaseAdmin();
  await supabase.from('shipping_rules').delete().eq('id', id);
  revalidatePath('/admin/shipping');
}