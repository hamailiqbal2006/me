#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if !me_desktop_lib::try_coursera_native_host() { me_desktop_lib::run() }
}
