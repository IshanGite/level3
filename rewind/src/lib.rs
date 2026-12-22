//! REWIND rebuilds a whole market as it was publicly known on any day, typically in under a millisecond.
//!
//! Every filed value has two dates: the day it describes and the day the public could read it.
//! A database answers "what was known on day D?" by filtering and ranking the whole table again.
//! This engine does that ranking once. Each value is live over one unbroken stretch of days:
//!
//! ```text
//! from  the day it was filed
//! until the holder's next filing on the same asset, or 200 days after the date it describes
//! ```
//!
//! So moving the clock from day A to day B only touches values whose stretch starts or ends
//! between A and B, and moving back is the same step in reverse. There is no undo log.
//!
//! ```text
//!   codec.rs     lossless column compression: bit-packed integers, decimals stored as integers
//!   tape.rs      the file: checked, bounds-tested, never trusted
//!   timeline.rs  values to stretches, sorted by start and by end
//!   engine.rs    the live market: sorted quotes per instrument, exact running totals, state hash
//!   wasm.rs      the browser's door: plain pointers into memory, no generated glue
//! ```
pub mod codec;
pub mod engine;
pub mod tape;
pub mod timeline;
mod wasm;

/// SplitMix64: turns a counter into well-mixed bits. Used for state hashes and for test data.
pub fn mix(x: u64) -> u64 {
    let mut z = x.wrapping_add(0x9e37_79b9_7f4a_7c15);
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}
