//! Puts back what an edit was not meant to change: `cargo run --example keep -- original.png edited.png`. The edited file is replaced.
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let share = null_core::assets::keep_rest(a[0].as_ref(), a[1].as_ref()).unwrap();
    println!("{:.1}% of the picture changed", share * 100.0);
}
