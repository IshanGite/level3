use waterfall::api::answer;
const FINAL: &str = include_str!("../../data/public/deals/servicetitan.2024-12-12.txt");
#[test]
fn every_operation_answers() {
    for head in ["op deal\nvalue 6.4e9", "op clauses\nvalue 6.4e9", "op moves\nvalue 6.4e9\nclass 11", "op listing\nprice 71\non 2024-12-13", "op marks\nmarks 2=78.85,9=78.85", "op bid\nrevenue 685e6\ngrowth 0.2\nmargin_exit 0.3\nmultiple 20"] {
        let t = std::time::Instant::now();
        let a = answer(&format!("{head}\n\n{FINAL}"));
        println!("{:?} {} bytes {}", t.elapsed(), a.len(), &a[..a.len().min(420)]);
        assert!(!a.contains("\"error\"") && a.starts_with('{') && a.ends_with('}'));
    }
    assert!(answer("op deal\nvalue x\n\ncompany").contains("error"));
    assert!(answer("").contains("error"));
}
