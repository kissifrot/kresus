use super::*;
use crate::accounts::create_account_in_db;
use crate::test_support::{account, database};

#[test]
fn forecast_separates_current_balance_from_future_transactions() {
    let db = database();
    db.execute("INSERT INTO accounts (id,name,kind,opening_balance_cents,bank) VALUES ('forecast','Forecast','Épargne',10000,'')", []).unwrap();
    db.execute("INSERT INTO transactions (id,account_id,operation_date,label,category,amount_cents) VALUES ('past','forecast','2027-01-01','Past','Divers',-1000),('today','forecast','2027-01-15','Today','Divers',200),('future','forecast','2027-02-01','Future','Divers',-500),('outside','forecast','2027-05-01','Outside','Divers',-100)", []).unwrap();
    let forecast =
        forecast_transactions_in_db(&db, "forecast", "2027-01-15", "2027-04-15").unwrap();
    assert_eq!(forecast.balance, 9200);
    assert_eq!(forecast.transactions.len(), 1);
    assert_eq!(
        (
            forecast.transactions[0].date.as_str(),
            forecast.transactions[0].amount
        ),
        ("2027-02-01", -500)
    );
    assert!(forecast_transactions_in_db(&db, "forecast", "2027-02-30", "2027-04-15").is_err());
    assert!(forecast_transactions_in_db(&db, "missing", "2027-01-15", "2027-04-15").is_err());
}

fn operation(id: &str, account_id: &str, amount: f64) -> NewTransaction {
    NewTransaction {
        id: id.into(),
        account_id: account_id.into(),
        date: "2027-01-15".into(),
        label: "Groceries".into(),
        category: "Food".into(),
        cheque: Some("0012345".into()),
        reference: None,
        amount: (amount * 100.0).round() as i64,
        note: None,
        splits: None,
    }
}

#[test]
fn split_operations_are_single_register_entries_and_edits_are_atomic() {
    let db = database();
    let parts = || {
        vec![
            TransactionSplit {
                category: "Alimentation".into(),
                amount: -8031,
                note: None,
            },
            TransactionSplit {
                category: "Entretien".into(),
                amount: -2069,
                note: Some("Lessive".into()),
            },
            TransactionSplit {
                category: "Alimentation".into(),
                amount: 100,
                note: None,
            },
        ]
    };
    let mut invalid = operation("bad-split", "ccp", -100.01);
    invalid.splits = Some(parts());
    assert!(create_transaction_in_db(&db, invalid).is_err());
    assert!(list_transactions_in_db(&db, "ccp").unwrap().is_empty());

    let mut entry = operation("split", "ccp", -100.0);
    entry.splits = Some(parts());
    create_transaction_in_db(&db, entry).unwrap();
    assert!(
        payee_defaults_in_db(&db, "ccp", "Groceries")
            .unwrap()
            .is_none()
    );
    toggle_transaction_in_db(&db, "split").unwrap();
    let register = list_register_in_db(
        &db,
        "ccp",
        "all",
        1,
        "2027-01",
        "lessive",
        Default::default(),
    )
    .unwrap();
    assert_eq!(register.total_count, 1);
    assert_eq!(register.rows[0].running_balance, -10000);
    assert_eq!(register.rows[0].transaction.splits[1].amount, -2069);
    assert!(register.rows[0].transaction.reconciled);
    let search = search_operations_in_db(&db, 1, "ENTRETIEN", Default::default()).unwrap();
    assert_eq!(search.rows.len(), 1);
    assert_eq!(search.rows[0].id, "split");

    let mut bad_edit = operation("split", "ccp", -99.0);
    bad_edit.splits = Some(parts());
    assert!(update_transaction_in_db(&db, bad_edit).is_err());
    let saved = list_transactions_in_db(&db, "ccp").unwrap().pop().unwrap();
    assert_eq!(saved.amount, -10000);
    assert!(saved.reconciled);
    assert_eq!(saved.splits.len(), 3);

    let mut simple = operation("split", "ccp", -100.0);
    simple.splits = Some(vec![]);
    update_transaction_in_db(&db, simple).unwrap();
    assert!(
        list_transactions_in_db(&db, "ccp").unwrap()[0]
            .splits
            .is_empty()
    );
    let mut entry = operation("split", "ccp", -100.0);
    entry.splits = Some(parts());
    update_transaction_in_db(&db, entry).unwrap();
    delete_transaction_in_db(&db, "split").unwrap();
    let remaining: i64 = db
        .query_row("SELECT count(*) FROM transaction_splits", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(remaining, 0);
}

#[test]
fn payee_length_is_limited_but_an_existing_long_payee_can_be_kept() {
    let db = database();
    let mut item = operation("length", "ccp", -10.0);
    item.label = "😀".repeat(100);
    create_transaction_in_db(&db, item).unwrap();
    let long = "é".repeat(201);
    db.execute(
        "UPDATE transactions SET label=?1 WHERE id='length'",
        [&long],
    )
    .unwrap();
    let mut edited = operation("length", "ccp", -12.0);
    edited.label = long.clone();
    update_transaction_in_db(&db, edited).unwrap();
    let mut invalid = operation("length", "ccp", -12.0);
    invalid.label = format!("{long}x");
    assert!(update_transaction_in_db(&db, invalid).is_err());
    let saved: (String, i64) = db
        .query_row(
            "SELECT label,amount_cents FROM transactions WHERE id='length'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    assert_eq!(saved, (long, -1200));
}

#[test]
fn payee_defaults_use_account_date_then_entry_order() {
    let db = database();
    create_transaction_in_db(&db, operation("first", "ccp", -10.0)).unwrap();
    let mut latest = operation("latest", "ccp", 25.32);
    latest.category = "Refund".into();
    create_transaction_in_db(&db, latest).unwrap();
    let mut older = operation("older", "ccp", -20.0);
    older.date = "2027-01-14".into();
    create_transaction_in_db(&db, older).unwrap();
    assert!(
        payee_defaults_in_db(&db, "sylvie", "Groceries")
            .unwrap()
            .is_none()
    );
    create_transaction_in_db(&db, operation("other", "sylvie", -5.0)).unwrap();
    let defaults = payee_defaults_in_db(&db, "ccp", "groceries")
        .unwrap()
        .unwrap();
    assert_eq!(defaults.amount, 2532);
    assert_eq!(defaults.category, "Refund");
}

#[test]
fn payee_suggestions_are_distinct_shared_across_accounts_and_exclude_transfers() {
    let mut db = database();
    let mut first = operation("payee-one", "ccp", -10.0);
    first.label = "  Boulangerie Test  ".into();
    let mut second = operation("payee-two", "sylvie", -5.0);
    second.label = "boulangerie test".into();
    let mut empty = operation("payee-empty", "ccp", -1.0);
    empty.label = "   ".into();
    create_transaction_in_db(&db, first).unwrap();
    create_transaction_in_db(&db, second).unwrap();
    create_transaction_in_db(&db, empty).unwrap();
    create_transfer_in_db(&mut db, transfer()).unwrap();
    let labels = list_payees_in_db(&db).unwrap();
    assert_eq!(
        labels
            .iter()
            .filter(|label| label.eq_ignore_ascii_case("Boulangerie Test"))
            .count(),
        1
    );
    assert!(!labels.iter().any(|label| label.trim().is_empty()
        || label.starts_with("Virement vers ")
        || label.starts_with("Virement depuis ")));
    delete_transaction_in_db(&db, "payee-one").unwrap();
    assert!(
        list_payees_in_db(&db)
            .unwrap()
            .contains(&"boulangerie test".to_string())
    );
    delete_transaction_in_db(&db, "payee-two").unwrap();
    assert!(
        !list_payees_in_db(&db)
            .unwrap()
            .iter()
            .any(|label| label.eq_ignore_ascii_case("Boulangerie Test"))
    );
}

fn transfer() -> NewTransfer {
    NewTransfer {
        debit_reference: None,
        credit_reference: None,
        id: "transfer".into(),
        source_id: "ccp".into(),
        destination_id: "sylvie".into(),
        date: "2027-03-15".into(),
        amount: 12345,
        category: "Divers".into(),
        note: "Épargne familiale".into(),
    }
}

#[test]
fn references_obey_the_limit_and_are_preserved_on_both_transfer_sides() {
    let mut db = database();
    let mut op = operation("ref-limit", "ccp", -10.0);
    op.cheque = None;
    op.reference = Some("é".repeat(50));
    create_transaction_in_db(&db, op).unwrap();
    let created = list_transactions_in_db(&db, "ccp")
        .unwrap()
        .into_iter()
        .find(|t| t.id == "ref-limit")
        .unwrap();
    assert_eq!(created.reference.as_deref(), Some("é".repeat(50).as_str()));
    let mut update = operation("ref-limit", "ccp", -10.0);
    update.cheque = None;
    update.reference = Some("x".repeat(51));
    assert!(update_transaction_in_db(&db, update).is_err());
    let mut invalid = operation("ref-invalid", "ccp", -10.0);
    invalid.cheque = None;
    invalid.reference = Some("é".repeat(51));
    assert!(create_transaction_in_db(&db, invalid).is_err());
    let mut t = transfer();
    t.debit_reference = Some("Débit-42".into());
    t.credit_reference = Some("Crédit-42".into());
    create_transfer_in_db(&mut db, t).unwrap();
    let values: (String, String) = db.query_row("SELECT d.reference,c.reference FROM transfers t JOIN transactions d ON d.id=t.debit_id JOIN transactions c ON c.id=t.credit_id WHERE t.id='transfer'", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
    assert_eq!(values, ("Débit-42".into(), "Crédit-42".into()));
    let loaded = get_transfer_in_db(&db, "transfer").unwrap();
    assert_eq!(loaded.debit_reference.as_deref(), Some("Débit-42"));
    assert_eq!(loaded.credit_reference.as_deref(), Some("Crédit-42"));
    let mut limit_update = loaded;
    limit_update.debit_reference = Some("x".repeat(50));
    update_transfer_in_db(&mut db, limit_update).unwrap();
    let mut overlong_update = get_transfer_in_db(&db, "transfer").unwrap();
    overlong_update.debit_reference = Some("x".repeat(51));
    assert!(update_transfer_in_db(&mut db, overlong_update).is_err());
    let mut invalid = transfer();
    invalid.id = "long".into();
    invalid.credit_reference = Some("😀".repeat(26));
    assert!(create_transfer_in_db(&mut db, invalid).is_err());
}

#[test]
fn transfer_creates_linked_opposite_operations_and_can_be_deleted_from_either_account() {
    for delete_id in ["transfer-debit", "transfer-credit"] {
        let mut db = database();
        create_transfer_in_db(&mut db, transfer()).unwrap();
        let debit = list_transactions_in_db(&db, "ccp")
            .unwrap()
            .into_iter()
            .find(|item| item.id == "transfer-debit")
            .unwrap();
        let credit = list_transactions_in_db(&db, "sylvie")
            .unwrap()
            .into_iter()
            .find(|item| item.id == "transfer-credit")
            .unwrap();
        assert_eq!((debit.amount, credit.amount), (-12345, 12345));
        assert_eq!(
            (debit.transfer_id.as_deref(), credit.transfer_id.as_deref()),
            (Some("transfer"), Some("transfer"))
        );
        assert_eq!(
            (debit.date.as_str(), credit.date.as_str()),
            ("2027-03-15", "2027-03-15")
        );
        assert_eq!(debit.note.as_deref(), Some("Épargne familiale"));
        assert!(!debit.reconciled && !credit.reconciled);
        assert!(update_transaction_in_db(&db, operation("transfer-debit", "ccp", 2.0)).is_err());
        toggle_transaction_in_db(&db, "transfer-debit").unwrap();
        let flags: (i64, i64) = db.query_row("SELECT (SELECT reconciled FROM transactions WHERE id='transfer-debit'), (SELECT reconciled FROM transactions WHERE id='transfer-credit')", [], |r| Ok((r.get(0)?,r.get(1)?))).unwrap();
        assert_eq!(flags, (1, 0));
        delete_transaction_in_db(&db, delete_id).unwrap();
        let remaining: i64 = db.query_row("SELECT COUNT(*) FROM transactions WHERE id IN ('transfer-debit','transfer-credit')", [], |r| r.get(0)).unwrap();
        let links: i64 = db
            .query_row(
                "SELECT COUNT(*) FROM transfers WHERE id='transfer'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!((remaining, links), (0, 0));
    }
}

#[test]
fn invalid_or_failed_transfer_never_leaves_a_partial_operation() {
    let mut db = database();
    let mut same = transfer();
    same.destination_id = same.source_id.clone();
    assert!(create_transfer_in_db(&mut db, same).is_err());
    let mut missing = transfer();
    missing.destination_id = "missing".into();
    assert!(create_transfer_in_db(&mut db, missing).is_err());
    let mut bad_amount = transfer();
    bad_amount.amount = 0;
    assert!(create_transfer_in_db(&mut db, bad_amount).is_err());
    let mut bad_date = transfer();
    bad_date.date = "2027-02-29".into();
    assert!(create_transfer_in_db(&mut db, bad_date).is_err());
    db.execute_batch("CREATE TRIGGER reject_credit BEFORE INSERT ON transactions WHEN NEW.id = 'transfer-credit' BEGIN SELECT RAISE(ABORT, 'failure'); END;").unwrap();
    assert!(create_transfer_in_db(&mut db, transfer()).is_err());
    let count: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM transactions WHERE id LIKE 'transfer-%'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(count, 0);
}

#[test]
fn updating_transfer_resets_reconciliation_only_for_the_moved_entry() {
    let mut db = database();
    create_transfer_in_db(&mut db, transfer()).unwrap();
    toggle_transaction_in_db(&db, "transfer-debit").unwrap();
    toggle_transaction_in_db(&db, "transfer-credit").unwrap();
    let loaded = get_transfer_in_db(&db, "transfer").unwrap();
    assert_eq!(
        (
            loaded.source_id.as_str(),
            loaded.destination_id.as_str(),
            loaded.amount
        ),
        ("ccp", "sylvie", 12345)
    );
    let mut changed = loaded;
    changed.source_id = "livret-michel".into();
    changed.date = "2028-02-29".into();
    changed.amount = 7890;
    changed.category = "Alimentation".into();
    changed.note = "Updated".into();
    update_transfer_in_db(&mut db, changed).unwrap();
    let debit = list_transactions_in_db(&db, "livret-michel")
        .unwrap()
        .into_iter()
        .find(|item| item.id == "transfer-debit")
        .unwrap();
    let credit = list_transactions_in_db(&db, "sylvie")
        .unwrap()
        .into_iter()
        .find(|item| item.id == "transfer-credit")
        .unwrap();
    assert_eq!((debit.amount, credit.amount), (-7890, 7890));
    assert_eq!(
        (debit.date.as_str(), credit.date.as_str()),
        ("2028-02-29", "2028-02-29")
    );
    assert_eq!(
        (debit.category.as_str(), credit.category.as_str()),
        ("Alimentation", "Alimentation")
    );
    assert_eq!(
        (debit.note.as_deref(), credit.note.as_deref()),
        (Some("Updated"), Some("Updated"))
    );
    assert!(!debit.reconciled && credit.reconciled);
    assert_eq!(
        (debit.transfer_id.as_deref(), credit.transfer_id.as_deref()),
        (Some("transfer"), Some("transfer"))
    );
    assert!(
        !list_transactions_in_db(&db, "ccp")
            .unwrap()
            .iter()
            .any(|item| item.id == "transfer-debit")
    );
}

#[test]
fn failed_transfer_update_rolls_back_both_operations() {
    let mut db = database();
    create_transfer_in_db(&mut db, transfer()).unwrap();
    let mut invalid = transfer();
    invalid.destination_id = invalid.source_id.clone();
    assert!(update_transfer_in_db(&mut db, invalid).is_err());
    let mut missing = transfer();
    missing.destination_id = "missing".into();
    assert!(update_transfer_in_db(&mut db, missing).is_err());
    db.execute_batch("CREATE TRIGGER reject_transfer_credit BEFORE UPDATE ON transactions WHEN NEW.id = 'transfer-credit' BEGIN SELECT RAISE(ABORT, 'failure'); END;").unwrap();
    let mut changed = transfer();
    changed.amount = 2000;
    changed.date = "2027-04-01".into();
    assert!(update_transfer_in_db(&mut db, changed).is_err());
    let saved = get_transfer_in_db(&db, "transfer").unwrap();
    assert_eq!((saved.amount, saved.date.as_str()), (12345, "2027-03-15"));
    let amounts: (i64, i64) = db.query_row("SELECT (SELECT amount_cents FROM transactions WHERE id='transfer-debit'), (SELECT amount_cents FROM transactions WHERE id='transfer-credit')", [], |r| Ok((r.get(0)?,r.get(1)?))).unwrap();
    assert_eq!(amounts, (-12345, 12345));
}

#[test]
fn operations_are_saved_as_cents_and_listed_by_account_and_date() {
    let mut db = database();
    create_account_in_db(&mut db, account("new-account", "Compte courant", 0.0)).unwrap();
    let mut later = operation("later", "new-account", 123.45);
    later.date = "2027-02-10".into();
    create_transaction_in_db(&db, later).unwrap();
    create_transaction_in_db(&db, operation("earlier", "new-account", -12.34)).unwrap();
    let rows = list_transactions_in_db(&db, "new-account").unwrap();
    assert_eq!(rows.len(), 2);
    assert_eq!(
        (
            &rows[0].id,
            rows[0].amount,
            &rows[0].cheque,
            rows[0].reconciled
        ),
        (
            &"earlier".to_string(),
            -1234,
            &Some("0012345".into()),
            false
        )
    );
    assert_eq!((&rows[1].id, rows[1].amount), (&"later".to_string(), 12345));
    let cents: i64 = db
        .query_row(
            "SELECT amount_cents FROM transactions WHERE id = 'earlier'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(cents, -1234);
    assert!(create_transaction_in_db(&db, operation("no-account", "missing", 1.0)).is_err());
    assert!(create_transaction_in_db(&db, operation("earlier", "new-account", 1.0)).is_err());
    assert_eq!(
        list_transactions_in_db(&db, "new-account").unwrap().len(),
        2
    );
}

#[test]
fn operation_edit_preserves_reconciliation_and_note_and_checks_account() {
    let db = database();
    create_transaction_in_db(&db, operation("edit-me", "ccp", -12.34)).unwrap();
    db.execute(
        "UPDATE transactions SET note = 'Original note' WHERE id = 'edit-me'",
        [],
    )
    .unwrap();
    toggle_transaction_in_db(&db, "edit-me").unwrap();
    let mut wrong_account = operation("edit-me", "sylvie", 99.0);
    wrong_account.label = "Wrong".into();
    assert!(update_transaction_in_db(&db, wrong_account).is_err());
    let mut edit = operation("edit-me", "ccp", 99.95);
    edit.label = "Updated".into();
    edit.cheque = None;
    update_transaction_in_db(&db, edit).unwrap();
    let saved: (String, i64, Option<String>, i64, String) = db.query_row("SELECT label, amount_cents, cheque, reconciled, note FROM transactions WHERE id = 'edit-me'", [], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?))).unwrap();
    assert_eq!(
        saved,
        ("Updated".into(), 9995, None, 1, "Original note".into())
    );
    toggle_transaction_in_db(&db, "edit-me").unwrap();
    let reconciled: i64 = db
        .query_row(
            "SELECT reconciled FROM transactions WHERE id = 'edit-me'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(reconciled, 0);
}

#[test]
fn operation_comments_are_saved_edited_cleared_and_survive_reopening() {
    let path = crate::test_support::temporary_database_path();
    {
        let db = Connection::open(&path.0).unwrap();
        crate::test_support::initialize_test_accounts(&db);
        let mut entry = operation("comment-test", "ccp", -1.0);
        entry.label = "  Libellé  ".into();
        entry.category = "  Divers  ".into();
        entry.note = Some("  Première ligne\n<seconde ligne>  ".into());
        create_transaction_in_db(&db, entry).unwrap();
    }
    let db = Connection::open(&path.0).unwrap();
    crate::database::initialize_database(&db).unwrap();
    let stored = list_transactions_in_db(&db, "ccp")
        .unwrap()
        .into_iter()
        .find(|item| item.id == "comment-test")
        .unwrap();
    assert_eq!(stored.label, "Libellé");
    assert_eq!(stored.category, "Divers");
    assert_eq!(
        stored.note.as_deref(),
        Some("Première ligne\n<seconde ligne>")
    );
    let mut edit = operation("comment-test", "ccp", -1.0);
    edit.note = Some("  Commentaire modifié  ".into());
    update_transaction_in_db(&db, edit).unwrap();
    let stored = list_transactions_in_db(&db, "ccp")
        .unwrap()
        .into_iter()
        .find(|item| item.id == "comment-test")
        .unwrap();
    assert_eq!(stored.note.as_deref(), Some("Commentaire modifié"));
    let mut clear = operation("comment-test", "ccp", -1.0);
    clear.note = Some("  \n  ".into());
    update_transaction_in_db(&db, clear).unwrap();
    let stored = list_transactions_in_db(&db, "ccp")
        .unwrap()
        .into_iter()
        .find(|item| item.id == "comment-test")
        .unwrap();
    assert_eq!(stored.note, None);
}

#[test]
fn deleting_an_operation_keeps_other_operations() {
    let db = database();
    create_transaction_in_db(&db, operation("delete-me", "ccp", -10.0)).unwrap();
    create_transaction_in_db(&db, operation("keep-me", "ccp", 20.0)).unwrap();
    delete_transaction_in_db(&db, "delete-me").unwrap();
    let ids: Vec<String> = list_transactions_in_db(&db, "ccp")
        .unwrap()
        .into_iter()
        .map(|entry| entry.id)
        .collect();
    assert!(!ids.contains(&"delete-me".into()));
    assert!(ids.contains(&"keep-me".into()));
}

#[test]
fn api_amounts_are_integer_cents_and_reject_fractional_values() {
    let db = database();
    create_transaction_in_db(&db, operation("cent-test", "ccp", 0.29)).unwrap();
    let entry = list_transactions_in_db(&db, "ccp")
        .unwrap()
        .into_iter()
        .find(|item| item.id == "cent-test")
        .unwrap();
    assert_eq!(entry.amount, 29);
    let serialized = serde_json::to_value(entry).unwrap();
    assert_eq!(serialized["amount"], 29);
    let invalid = serde_json::json!({ "id": "x", "accountId": "ccp", "date": "2027-01-01", "label": "Test", "category": "Divers", "amount": 0.29 });
    assert!(serde_json::from_value::<NewTransaction>(invalid).is_err());
    let mut invalid = operation("zero", "ccp", 0.0);
    assert!(create_transaction_in_db(&db, invalid).is_err());
    invalid = operation("large", "ccp", 1_000_000_001.0);
    assert!(create_transaction_in_db(&db, invalid).is_err());
}

#[test]
fn register_pages_filter_after_calculating_balances_and_clamp_page() {
    let mut db = database();
    create_account_in_db(&mut db, account("paged", "Compte courant", 100.0)).unwrap();
    for i in 0..205 {
        let mut item = operation(
            &format!("row-{i:03}"),
            "paged",
            if i % 2 == 0 { 0.2 } else { -0.1 },
        );
        item.date = "2027-01-01".into();
        create_transaction_in_db(&db, item).unwrap();
    }
    let first =
        list_register_in_db(&db, "paged", "all", 1, "2027-01", "", Default::default()).unwrap();
    assert_eq!(
        (
            first.total_count,
            first.filtered_count,
            first.page_count,
            first.rows.len()
        ),
        (205, 205, 3, 100)
    );
    assert_eq!(
        (&first.rows[0].transaction.id, first.rows[0].running_balance),
        (&"row-204".to_string(), 11040)
    );
    assert_eq!(
        (
            first.income,
            first.expenses,
            first.credit_count,
            first.debit_count,
            first.unreconciled_count
        ),
        (2060, -1020, 103, 102, 205)
    );
    let monthly = list_register_in_db(
        &db,
        "paged",
        "month-credit",
        1,
        "2027-01",
        "",
        Default::default(),
    )
    .unwrap();
    assert_eq!((monthly.filtered_count, monthly.rows.len()), (103, 100));
    let other_month = list_register_in_db(
        &db,
        "paged",
        "month-debit",
        1,
        "2027-02",
        "",
        Default::default(),
    )
    .unwrap();
    assert_eq!((other_month.filtered_count, other_month.rows.len()), (0, 0));
    let second =
        list_register_in_db(&db, "paged", "all", 2, "2027-01", "", Default::default()).unwrap();
    assert_eq!(
        (
            &second.rows[0].transaction.id,
            second.rows[0].running_balance
        ),
        (&"row-104".to_string(), 10540)
    );
    let debit =
        list_register_in_db(&db, "paged", "debit", 99, "2027-02", "", Default::default()).unwrap();
    assert_eq!(
        (
            debit.page,
            debit.page_count,
            debit.filtered_count,
            debit.rows.len()
        ),
        (2, 2, 102, 2)
    );
    assert_eq!(
        (&debit.rows[1].transaction.id, debit.rows[1].running_balance),
        (&"row-001".to_string(), 10010)
    );
    assert_eq!((debit.income, debit.expenses), (0, 0));
    assert!(
        list_register_in_db(
            &db,
            "paged",
            "invalid",
            1,
            "2027-01",
            "",
            Default::default()
        )
        .is_err()
    );
    toggle_transaction_in_db(&db, "row-001").unwrap();
    let reconciled = list_register_in_db(
        &db,
        "paged",
        "reconciled",
        1,
        "2027-01",
        "",
        Default::default(),
    )
    .unwrap();
    assert_eq!(
        (
            reconciled.filtered_count,
            reconciled.unreconciled_count,
            reconciled.rows[0].running_balance
        ),
        (1, 204, 10010)
    );
    for i in 0..5 {
        delete_transaction_in_db(&db, &format!("row-{i:03}")).unwrap();
    }
    let last =
        list_register_in_db(&db, "paged", "all", 3, "2027-01", "", Default::default()).unwrap();
    assert_eq!((last.page, last.page_count, last.total_count), (2, 2, 200));
}

#[test]
fn register_page_includes_linked_transfer_identity() {
    let mut db = database();
    create_transfer_in_db(&mut db, transfer()).unwrap();
    let page = list_register_in_db(
        &db,
        "sylvie",
        "credit",
        1,
        "2027-03",
        "",
        Default::default(),
    )
    .unwrap();
    let item = page
        .rows
        .iter()
        .find(|row| row.transaction.id == "transfer-credit")
        .unwrap();
    assert_eq!(item.transaction.transfer_id.as_deref(), Some("transfer"));
}

#[test]
fn register_search_matches_text_across_history_and_combines_with_filters() {
    let mut db = database();
    create_account_in_db(&mut db, account("search", "Compte courant", 100.0)).unwrap();
    for i in 0..105 {
        let mut item = operation(&format!("search-{i:03}"), "search", -1.0);
        item.date = "2027-01-01".into();
        if i == 0 {
            item.label = "Électricité".into();
            item.note = Some("Facture annuelle".into());
            item.cheque = Some("1234567".into());
        }
        create_transaction_in_db(&db, item).unwrap();
    }
    let result = list_register_in_db(
        &db,
        "search",
        "debit",
        1,
        "2027-01",
        "  ÉLECTRICITÉ  ",
        Default::default(),
    )
    .unwrap();
    assert_eq!(
        (
            result.total_count,
            result.filtered_count,
            result.rows[0].running_balance
        ),
        (105, 1, 9900)
    );
    assert_eq!(
        list_register_in_db(
            &db,
            "search",
            "credit",
            1,
            "2027-01",
            "électricité",
            Default::default()
        )
        .unwrap()
        .filtered_count,
        0
    );
    for query in ["annuelle", "1234567"] {
        assert_eq!(
            list_register_in_db(
                &db,
                "search",
                "all",
                1,
                "2027-01",
                query,
                Default::default()
            )
            .unwrap()
            .filtered_count,
            1
        );
    }
    assert_eq!(
        list_register_in_db(&db, "search", "all", 1, "2027-01", "%", Default::default())
            .unwrap()
            .filtered_count,
        0
    );
}

#[test]
fn register_amount_range_filters_both_signs_and_preserves_history() {
    let mut db = database();
    create_account_in_db(&mut db, account("amount", "Compte courant", 100.0)).unwrap();
    for (id, amount, label) in [
        ("a", -20.10, "Facture"),
        ("b", -20.11, "Facture"),
        ("c", 20.10, "Facture"),
        ("d", 10.00, "Remboursement"),
    ] {
        let mut item = operation(id, "amount", amount);
        item.date = "2027-01-01".into();
        item.label = label.into();
        create_transaction_in_db(&db, item).unwrap();
    }
    let query = |filter, search, min, max| {
        list_register_in_db(
            &db,
            "amount",
            filter,
            1,
            "2027-01",
            search,
            RegisterRanges {
                amount: Some(AmountRange { min, max }),
                ..Default::default()
            },
        )
    };
    let exact = query("all", "", Some(2010), Some(2010)).unwrap();
    assert_eq!((exact.total_count, exact.filtered_count), (4, 2));
    assert_eq!(exact.rows[0].transaction.id, "c");
    assert_eq!(exact.rows[0].running_balance, 7989);
    assert_eq!(exact.rows[1].transaction.id, "a");
    assert_eq!((exact.income, exact.expenses), (3010, -4021));
    let range = query("debit", "facture", Some(2010), Some(2011)).unwrap();
    assert_eq!((range.filtered_count, range.rows.len()), (2, 2));
    assert_eq!(
        query("all", "", Some(2011), None).unwrap().filtered_count,
        1
    );
    assert_eq!(
        query("all", "facture", None, Some(1000))
            .unwrap()
            .filtered_count,
        0
    );
    assert_eq!(
        query("credit", "", None, Some(1000))
            .unwrap()
            .filtered_count,
        1
    );
    assert!(query("all", "", Some(2011), Some(2010)).is_err());
}

#[test]
fn register_period_includes_bounds_and_combines_with_other_filters() {
    let mut db = database();
    create_account_in_db(&mut db, account("period", "Compte courant", 100.0)).unwrap();
    for (id, date, amount) in [
        ("a", "2027-01-01", -10.0),
        ("b", "2027-01-02", -20.0),
        ("c", "2027-01-03", -5.0),
        ("d", "2027-01-04", -20.0),
        ("e", "2027-01-05", -20.0),
    ] {
        let mut item = operation(id, "period", amount);
        item.date = date.into();
        item.label = "Facture".into();
        create_transaction_in_db(&db, item).unwrap();
    }
    let query = |start: Option<&str>, end: Option<&str>| {
        list_register_in_db(
            &db,
            "period",
            "debit",
            1,
            "2027-01",
            "facture",
            RegisterRanges {
                amount: Some(AmountRange {
                    min: Some(2000),
                    max: Some(2000),
                }),
                dates: Some(DateRange {
                    start: start.map(str::to_owned),
                    end: end.map(str::to_owned),
                }),
            },
        )
    };
    let period = query(Some("2027-01-02"), Some("2027-01-04")).unwrap();
    assert_eq!(
        (period.total_count, period.filtered_count, period.expenses),
        (5, 2, -7500)
    );
    assert_eq!(period.rows[0].transaction.id, "d");
    assert_eq!(period.rows[0].running_balance, 4500);
    assert_eq!(period.rows[1].transaction.id, "b");
    assert_eq!(query(None, Some("2027-01-02")).unwrap().filtered_count, 1);
    assert_eq!(query(Some("2027-01-04"), None).unwrap().filtered_count, 2);
    assert_eq!(
        query(Some("2027-01-04"), Some("2027-01-04"))
            .unwrap()
            .filtered_count,
        1
    );
    assert!(query(Some("2027-02-29"), None).is_err());
    assert!(query(Some("2027-01-04"), Some("2027-01-02")).is_err());
}

#[test]
fn sparse_search_pages_keep_balances_from_hidden_transactions_across_dates() {
    let mut db = database();
    create_account_in_db(&mut db, account("sparse", "Compte courant", 100.0)).unwrap();
    for i in 0..2_000 {
        let mut item = operation(
            &format!("sparse-{i:04}"),
            "sparse",
            if i % 2 == 0 { -2.0 } else { 1.0 },
        );
        item.date = format!("2027-01-{:02}", i / 100 + 1);
        item.label = if i % 17 == 0 { "Recherche" } else { "Masquée" }.into();
        create_transaction_in_db(&db, item).unwrap();
    }
    let mut seen = 0;
    for page in [1, 2] {
        let result = list_register_in_db(
            &db,
            "sparse",
            "all",
            page,
            "2027-01",
            "recherche",
            Default::default(),
        )
        .unwrap();
        assert_eq!(result.filtered_count, 118);
        assert_eq!(result.page_count, 2);
        for row in result.rows {
            let index: i64 = row
                .transaction
                .id
                .trim_start_matches("sparse-")
                .parse()
                .unwrap();
            let evens = index / 2 + 1;
            let odds = (index + 1) / 2;
            assert_eq!(row.running_balance, 10_000 - evens * 200 + odds * 100);
            seen += 1;
        }
    }
    assert_eq!(seen, 118);
}

#[test]
fn cheque_validation_is_shared_by_creation_and_editing() {
    let db = database();
    let mut item = operation("cheque-test", "ccp", -1.0);
    item.cheque = Some("123".into());
    assert!(create_transaction_in_db(&db, item).is_err());
    let mut valid = operation("cheque-test", "ccp", -1.0);
    valid.cheque = Some("0012345".into());
    create_transaction_in_db(&db, valid).unwrap();
    let mut invalid = operation("cheque-test", "ccp", -2.0);
    invalid.cheque = Some("abcdefg".into());
    assert!(update_transaction_in_db(&db, invalid).is_err());
    let saved: (Option<String>, i64) = db
        .query_row(
            "SELECT cheque,amount_cents FROM transactions WHERE id='cheque-test'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    assert_eq!(saved, (Some("0012345".into()), -100));
}

#[test]
fn balance_history_uses_daily_totals_and_prior_history_without_future_operations() {
    let mut db = database();
    create_account_in_db(&mut db, account("history", "Compte courant", 100.0)).unwrap();
    for (id, date, amount) in [
        ("before", "2027-01-01", 25.0),
        ("feb", "2028-02-29", -30.0),
        ("march", "2028-03-10", 10.0),
        ("future", "2028-03-21", 900.0),
    ] {
        let mut item = operation(id, "history", amount);
        item.date = date.into();
        create_transaction_in_db(&db, item).unwrap();
    }
    let points = balance_history_in_db(&db, "history", "2028-03-20").unwrap();
    assert_eq!(points.len(), 4);
    assert_eq!(
        (&points[0].date, points[0].balance),
        (&"2027-04-01".to_string(), 12500)
    );
    assert_eq!(
        (&points[1].date, points[1].balance),
        (&"2028-02-29".to_string(), 9500)
    );
    assert_eq!(
        (&points[3].date, points[3].balance),
        (&"2028-03-20".to_string(), 10500)
    );
    assert!(balance_history_in_db(&db, "missing", "2028-03-20").is_err());
    assert!(balance_history_in_db(&db, "history", "2028-02-30").is_err());
}

#[test]
fn register_orders_same_day_operations_by_entry_order_across_pages() {
    let mut db = database();
    create_account_in_db(&mut db, account("ordered", "Compte courant", 100.0)).unwrap();
    for index in (0..101).rev() {
        let mut item = operation(&format!("row-{index:03}"), "ordered", 1.0);
        item.date = "2027-01-01".into();
        create_transaction_in_db(&db, item).unwrap();
    }
    let first =
        list_register_in_db(&db, "ordered", "all", 1, "2027-01", "", Default::default()).unwrap();
    let second =
        list_register_in_db(&db, "ordered", "all", 2, "2027-01", "", Default::default()).unwrap();
    assert_eq!(first.rows[0].transaction.id, "row-000");
    assert_eq!(first.rows[0].running_balance, 20100);
    assert_eq!(second.rows[0].transaction.id, "row-100");
    assert_eq!(second.rows[0].running_balance, 10100);
    assert_eq!(
        operation_register_page(&db, "ordered", "row-099").unwrap(),
        1
    );
    assert_eq!(
        operation_register_page(&db, "ordered", "row-100").unwrap(),
        2
    );
    assert!(operation_register_page(&db, "ccp", "row-100").is_err());
}

#[test]
fn operation_search_filters_and_paginates_across_accounts() {
    let db = database();
    let mut matching = operation("debit", "ccp", -20.0);
    matching.note = Some("Électricité".into());
    create_transaction_in_db(&db, matching).unwrap();
    for index in 0..100 {
        let mut matching = operation(&format!("credit-{index}"), "sylvie", 20.0);
        matching.reference = Some("REF ÉLECTRICITÉ".into());
        create_transaction_in_db(&db, matching).unwrap();
    }
    let mut outside = operation("outside", "sylvie", 20.0);
    outside.date = "2027-01-16".into();
    outside.label = "Électricité".into();
    create_transaction_in_db(&db, outside).unwrap();
    let mut different_amount = operation("different", "sylvie", 21.0);
    different_amount.label = "Électricité".into();
    create_transaction_in_db(&db, different_amount).unwrap();
    let ranges = || RegisterRanges {
        amount: Some(AmountRange {
            min: Some(2_000),
            max: Some(2_000),
        }),
        dates: Some(DateRange {
            start: None,
            end: Some("2027-01-15".into()),
        }),
    };

    let first = search_operations_in_db(&db, 1, "  électricité  ", ranges()).unwrap();
    assert_eq!(first.filtered_count, 101);
    assert_eq!(first.page_count, 2);
    assert_eq!(first.rows.len(), 100);
    assert_eq!(first.rows[0].id, "credit-99");
    assert_eq!(first.rows[0].account_id, "sylvie");

    let second = search_operations_in_db(&db, 2, "électricité", ranges()).unwrap();
    assert_eq!(second.page, 2);
    assert_eq!(second.rows.len(), 1);
    assert_eq!(second.rows[0].id, "debit");
    assert_eq!(second.rows[0].account_id, "ccp");
}

#[test]
fn balance_history_includes_each_side_of_a_transfer_in_its_account() {
    let mut db = database();
    let t = transfer();
    create_transfer_in_db(&mut db, t).unwrap();
    let source = balance_history_in_db(&db, "ccp", "2028-01-31").unwrap();
    let destination = balance_history_in_db(&db, "sylvie", "2028-01-31").unwrap();
    let source_balance = crate::accounts::list_accounts_in_db(&db, "2028-01-31")
        .unwrap()
        .into_iter()
        .find(|a| a.id == "ccp")
        .unwrap()
        .current_balance;
    let destination_balance = crate::accounts::list_accounts_in_db(&db, "2028-01-31")
        .unwrap()
        .into_iter()
        .find(|a| a.id == "sylvie")
        .unwrap()
        .current_balance;
    assert_eq!(source.last().unwrap().balance, source_balance);
    assert_eq!(destination.last().unwrap().balance, destination_balance);
}

#[test]
fn references_can_be_edited_and_searched_without_affecting_cheques_or_notes() {
    let db = database();
    let mut item = operation("reference-test", "ccp", -12.0);
    item.note = Some("Mémo".into());
    create_transaction_in_db(&db, item).unwrap();
    let mut update = operation("reference-test", "ccp", -12.0);
    update.reference = Some("  Réf-B  ".into());
    update.note = None;
    update_transaction_in_db(&db, update).unwrap();
    let entry = list_transactions_in_db(&db, "ccp")
        .unwrap()
        .into_iter()
        .find(|item| item.id == "reference-test")
        .unwrap();
    assert_eq!(entry.reference.as_deref(), Some("Réf-B"));
    assert_eq!(entry.note.as_deref(), Some("Mémo"));
    assert_eq!(entry.cheque.as_deref(), Some("0012345"));
    let page =
        list_register_in_db(&db, "ccp", "all", 1, "2027-01", "réf-b", Default::default()).unwrap();
    assert_eq!(serde_json::to_value(page).unwrap()["filteredCount"], 1);
}

#[test]
fn transfer_references_remain_independent_when_editing_or_reversing_accounts() {
    let mut db = database();
    create_transfer_in_db(&mut db, transfer()).unwrap();
    db.execute(
        "UPDATE transactions SET reference='Initiale' WHERE id='transfer-debit'",
        [],
    )
    .unwrap();
    let mut edited = get_transfer_in_db(&db, "transfer").unwrap();
    assert_eq!(edited.debit_reference.as_deref(), Some("Initiale"));
    assert_eq!(edited.credit_reference, None);
    edited.source_id = "sylvie".into();
    edited.destination_id = "ccp".into();
    edited.debit_reference = Some("Débit modifié".into());
    edited.credit_reference = Some("Crédit distinct".into());
    update_transfer_in_db(&mut db, edited).unwrap();
    let pair: (String, String) = db.query_row("SELECT d.reference,c.reference FROM transfers t JOIN transactions d ON d.id=t.debit_id JOIN transactions c ON c.id=t.credit_id WHERE t.id='transfer'", [], |r| Ok((r.get(0)?,r.get(1)?))).unwrap();
    assert_eq!(pair, ("Débit modifié".into(), "Crédit distinct".into()));
}
