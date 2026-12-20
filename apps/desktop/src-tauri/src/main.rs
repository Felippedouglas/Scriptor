// Impede a abertura de um console extra no Windows em build de produção.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    scriptor_desktop_lib::run()
}
