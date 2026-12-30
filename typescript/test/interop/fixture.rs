//! Test-only, public seed. Never use this key for funds.
use qubit_core::{Address, Encode, SignedTransaction, Transaction, TxBody};
use qubit_crypto::DsaKeypair;
use std::io::{self, Write};

fn main() {
    let key = DsaKeypair::from_seed([42; 32]);
    let chain = [17; 32];
    let recipient = Address([34; 32]);
    let value = (1u128 << 100) + 31;
    let mut out = io::stdout().lock();
    for body in [
        TxBody::Transfer { recipient, value },
        TxBody::AssetTransfer { asset_id: 257, recipient, value },
        TxBody::Bond { kem_key: [7; 1184], amount: value },
        TxBody::BeginUnbond { amount: value },
        TxBody::Unjail,
    ] {
        let tx = Transaction {
            sender: key.public.0,
            nonce: if matches!(&body, TxBody::Transfer { .. }) { u64::MAX - 3 } else { 12 },
            fee_cap: (1u128 << 80) + 7,
            tip: 9,
            body,
        };
        let message = tx.signing_bytes(&chain);
        let signed = SignedTransaction { tx, signature: key.sign(&message).0 };
        assert!(signed.verify(&chain));
        let mut wire = Vec::new();
        signed.encode(&mut wire);
        out.write_all(&message).unwrap();
        out.write_all(&wire).unwrap();
        out.write_all(Address::from_public_key(&key.public.0).as_bytes()).unwrap();
        out.write_all(&signed.hash()).unwrap();
    }
}
