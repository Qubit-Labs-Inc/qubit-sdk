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
    ] {
        let tx = Transaction {
            sender: key.public.0,
            nonce: u64::MAX - 3,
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
    }
}
