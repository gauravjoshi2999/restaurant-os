"""Check the Owner's actual form controls in the synthetic browser checkout."""
def check_mobile_checkin(browser, base):
    results = []
    page = browser.new_page()
    try:
        for width in [320, 360, 390, 430]:
            page.set_viewport_size({'width': width, 'height': 720})
            page.goto(base + '/?embedded=1')
            page.wait_for_function('window.qaOwner?.app?.ready("shell")')
            page.evaluate("""async () => {
                const {app,hotel,rpcFixtures}=qaOwner;
                hotel.named_checkin_receipts=true;
                // Home may already have read the unmodified synthetic workspace.
                app.invalidate("hotel");
                rpcFixtures.bite_owner_pro_hotel_quote={total:10000,hash:'synthetic'};
                await app.go('checkin');
            }""")
            page.locator('[data-act="h-repeat-guest"]').click()
            page.locator('[data-act="h-repeat-pick"]').first.click()
            # Remove a previously saved copy from this draft, then select the same file again.
            cards = page.locator('#h-checkin-form .h-doc-card')
            back = cards.nth(1)
            remove_copy = back.locator('[data-act="h-checkin-id-remove"]')
            assert cards.first.locator('[data-act="h-checkin-id-remove"]').count() == 1
            back_file = back.locator('input[type="file"]:not([capture])')
            sample = {'name': 'synthetic.pdf', 'mimeType': 'application/pdf',
                      'buffer': b'%PDF-1.4\nsynthetic masked ID fixture\n%%EOF'}
            remove_copy.click()
            assert remove_copy.count() == 0
            back_file.set_input_files(sample)
            remove_copy.wait_for()
            remove_copy.click()
            back_file.set_input_files(sample)
            remove_copy.wait_for()
            assert cards.first.locator('[data-act="h-checkin-id-view"]').count() == 1
            mode = page.locator('[name="transport"]')
            plate = page.locator('[name="vehicleNumber"]')
            for value in ['Bus', 'Car', 'Train', 'Bike']:
                mode.select_option(value)
                if value in ['Bus', 'Train']:
                    assert plate.count() == 0
                else:
                    assert plate.is_visible() and plate.get_attribute('required') is None
                    if value == 'Car':
                        plate.fill('RJ TEST')
            assert plate.input_value() == ''
            page.locator('[name="maskedConfirmed"]').check()
            form = page.locator('#h-checkin-form')
            form.locator('[type="submit"]').click()
            page.locator('[name="advance"]').wait_for()
            def check_top():
                box = page.locator('#h-checkin-steps').bounding_box()
                assert box and 0 <= box['y'] < 220, box
            check_top()
            assert page.locator('[name="advance"]').input_value() == ''
            assert all(not el.input_value() for el in form.locator('input[name^="female_"],input[name^="children_"]').all())
            assert not form.locator('[name="security"]').is_visible()
            form.locator('details summary').click()
            form.locator('[name="security"]').fill('100')
            form.locator('[name="advance"]').fill('500')
            form.locator('[name="method"]').select_option('bank')
            assert form.locator('[name="security"]').input_value() == '100'
            assert not form.locator('[name="reference"]').count()
            form.locator('[name="accountNote"]').fill('Synthetic Receiver')
            form.locator('[type="submit"]').click()
            form.locator('.h-review-block').first.wait_for()
            check_top()
            assert 'Synthetic Receiver' in form.inner_text()
            page.locator('[data-act="h-checkin-back"]').click()
            check_top()
            assert form.locator('[name="advance"]').input_value() == '500'
            form.locator('[name="method"]').select_option('cash')
            assert form.locator('[name="accountNote"]').count() == 0
            assert form.locator('[name="security"]').input_value() == '100'
            group_setup = """async()=>{await qaOwner.app.go('family-checkin');qaOwner.app.s.hotel.draft.step=2;qaOwner.app.refresh();}"""
            page.evaluate(group_setup)
            options=form.locator('[data-change="h-draft-room"]')
            assert options.count() >= 2
            before=form.locator('[name="roomChoice"]:checked').count()
            form.locator('[name="roomChoice"]:not(:checked)').first.click()
            assert form.locator('[name="roomChoice"]:checked').count() == before+1
            if width == 390:
                page.evaluate('''async () => {
                    const {app,tables,scope}=qaOwner;
                    tables.bite_folio_entries=['Gaurav','Anchal','Partap'].map((name,i)=>({
                        id:'receipt-'+i,property_id:scope.propertyId,account_note:name,
                        created_at:'2026-12-02T06:00:00Z',kind:'advance',status:i?'pending':'confirmed',
                        method:'Bank Transfer',amount:100+i
                    }));
                    await app.go('reports');
                }''')
                page.locator('[data-act="op-hotel-receivers"]').click()
                report=page.locator('form[data-form="op-hotel-receivers-load"]')
                report.locator('[name="month"]').fill('2026-12')
                report.locator('[type="submit"]').click()
                for name in ['Gaurav', 'Anchal', 'Partap']:
                    page.locator('dialog td').filter(has_text=name).first.wait_for()
            results.append(width)
    finally:
        page.close()
    return results
