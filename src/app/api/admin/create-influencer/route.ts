import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin, supabaseServerClient } from '@/lib/supabaseServer';
import { isAdmin } from '@/lib/roles';

export async function POST(req: NextRequest) {
  const authClient = supabaseServerClient();
  const { data: { user } } = await authClient.auth.getUser();
  if (!isAdmin(user)) {
    return NextResponse.json({ message: 'Unauthorized.' }, { status: 401 });
  }

  const body = await req.json();
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const commission_per_order = Number(body.commission_per_order) || 0;
  const couponCode = String(body.coupon_code || '').trim().toUpperCase();

  if (!name || !email || password.length < 8) {
    return NextResponse.json(
      { message: 'Name, email and a password of at least 8 characters are required.' },
      { status: 400 }
    );
  }
  if (commission_per_order < 0) {
    return NextResponse.json({ message: 'Commission cannot be negative.' }, { status: 400 });
  }
  if (couponCode && !/^[A-Z0-9_-]{3,30}$/.test(couponCode)) {
    return NextResponse.json(
      { message: 'Coupon code must be 3-30 characters: letters, numbers, - or _ only.' },
      { status: 400 }
    );
  }

  const supabase = supabaseAdmin();

  // Check the coupon BEFORE creating anything, so we never half-create an influencer.
  let existingCoupon: { id: number; influencer_id: string | null } | null = null;
  if (couponCode) {
    const { data } = await supabase
      .from('coupons')
      .select('id, influencer_id')
      .eq('code', couponCode)
      .maybeSingle();
    existingCoupon = data;
    if (existingCoupon?.influencer_id) {
      return NextResponse.json(
        { message: `Coupon "${couponCode}" is already linked to another influencer. Unlink it first on the Coupons page.` },
        { status: 400 }
      );
    }
  }

  const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { role: 'influencer' },
  });

  if (authError || !authUser?.user) {
    return NextResponse.json(
      { message: authError?.message || 'Failed to create login for influencer.' },
      { status: 400 }
    );
  }

  const userId = authUser.user.id;

  const { data: influencer, error: influencerError } = await supabase
    .from('influencers')
    .insert({
      id: userId,
      auth_user_id: userId,
      name,
      email,
      commission_per_order,
    })
    .select()
    .single();

  if (influencerError) {
    await supabase.auth.admin.deleteUser(userId);
    return NextResponse.json({ message: influencerError.message }, { status: 400 });
  }

  if (couponCode) {
    if (existingCoupon) {
      // Coupon already exists: just link it. Its discount settings are left untouched.
      const { error: linkError } = await supabase
        .from('coupons')
        .update({ influencer_id: influencer.id })
        .eq('id', existingCoupon.id);
      if (linkError) {
        return NextResponse.json(
          { message: `Influencer created, but coupon linking failed: ${linkError.message}` },
          { status: 207 }
        );
      }
    } else {
      // New code: create it INACTIVE with 0 discount. Set the real discount on the
      // Coupons page and enable it there.
      const { error: insertError } = await supabase.from('coupons').insert({
        code: couponCode,
        discount_type: 'percent',
        discount_value: 0,
        influencer_id: influencer.id,
        active: false,
      });
      if (insertError) {
        return NextResponse.json(
          { message: `Influencer created, but coupon creation failed: ${insertError.message}` },
          { status: 207 }
        );
      }
      return NextResponse.json({
        success: true,
        influencer,
        message: `Created. Coupon "${couponCode}" is OFF with 0 discount. Go to the Coupons page, set its discount and enable it.`,
      });
    }
  }

  return NextResponse.json({ success: true, influencer });
}