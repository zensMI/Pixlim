use jpeg_encoder::{ColorType, Encoder, SamplingFactor};
use std::cell::RefCell;
use texpresso::Format;

// The JS caller copies bytes in and out synchronously. No pointers are accepted
// back from JS, and each instance owns its buffers.
thread_local! {
    static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[no_mangle]
pub fn reserve_input(size: usize) -> *mut u8 {
    INPUT.with_borrow_mut(|buf| {
        buf.resize(size, 0);
        buf.as_mut_ptr()
    })
}

#[no_mangle]
pub fn output_len() -> usize {
    OUTPUT.with_borrow(|buf| buf.len())
}

#[no_mangle]
pub fn convert(
    mode: u32,
    width: usize,
    height: usize,
    quality: u8,
    progressive: bool,
) -> *const u8 {
    INPUT.with_borrow(|input| {
        OUTPUT.with_borrow_mut(|out| {
            out.clear();
            if mode == 0 {
                let mut enc = Encoder::new(&mut *out, quality);
                enc.set_sampling_factor(SamplingFactor::F_2_1);
                enc.set_progressive(progressive);
                if enc
                    .encode(input, width as u16, height as u16, ColorType::Rgba)
                    .is_err()
                {
                    out.clear();
                }
            } else {
                let fmt = if mode & 1 == 1 {
                    Format::Bc1
                } else {
                    Format::Bc3
                };
                if mode <= 2 {
                    out.resize(fmt.compressed_size(width, height), 0);
                    fmt.compress(input, width, height, Default::default(), out);
                } else {
                    out.resize(width * height * 4, 0);
                    fmt.decompress(input, width, height, out);
                }
            }
            out.as_ptr()
        })
    })
}
