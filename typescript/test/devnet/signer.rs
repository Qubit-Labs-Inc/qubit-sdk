//! Disposable devnet signer. No key files, environment secrets or network access.
use qubit_crypto::{DsaKeypair, KemKeypair};
use std::io::{self, Read, Write};

fn main() {
    let mut seed = [0u8; 32];
    let mut kem = [0u8; 64];
    let mut message = Vec::new();
    let mut input = io::stdin().lock();
    input.read_exact(&mut seed).unwrap();
    input.read_exact(&mut kem).unwrap();
    input.read_to_end(&mut message).unwrap();
    let key = DsaKeypair::from_seed(seed);
    let mut out = io::stdout().lock();
    if message.is_empty() {
        out.write_all(&key.public.0).unwrap();
        out.write_all(&KemKeypair::from_seed(kem).public.0).unwrap();
    } else {
        assert!(message.starts_with(b"qubit-tx/v3"));
        out.write_all(&key.sign(&message).0).unwrap();
    }
}
