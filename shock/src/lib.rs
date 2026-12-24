//! Lending funds as a network: what a failure does to them, and the smallest set of failures that breaks them.
pub mod book;
pub mod cascade;
pub mod proof;
pub mod search;
#[cfg(target_arch = "wasm32")]
pub mod wasm;
