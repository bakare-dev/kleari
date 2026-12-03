//! Turns the menu-bar popover's window into a non-activating `NSPanel`, which is what lets it
//! open over another app's full-screen space. An ordinary window of a Dock app can't: showing
//! it activates the app, and macOS goes to the app's own desktop instead.
//!
//! Tauri has no option for this, so the class of the window it made is changed in place. The
//! new class adds no storage of its own, and the change is refused unless it fits.
//!
//! `unfloat` must run before the window can be destroyed: macOS has already put observers on
//! the window under its own class, and tearing it down under another one throws an
//! Objective-C exception that ends the app.

use std::sync::{Mutex, PoisonError};

use objc2::runtime::{AnyClass, AnyObject};
use objc2::{define_class, ClassType, MainThreadMarker};
use objc2_app_kit::{
    NSPanel, NSStatusWindowLevel, NSWindow, NSWindowCollectionBehavior, NSWindowStyleMask,
};

define_class!(
    // SAFETY: NSPanel allows subclassing; this adds no instance variables and no `Drop`.
    #[unsafe(super(NSPanel))]
    #[name = "KleariPopoverPanel"]
    struct PopoverPanel;

    impl PopoverPanel {
        // A borderless window refuses keyboard focus unless told otherwise, and losing that
        // focus is what closes the popover.
        #[unsafe(method(canBecomeKeyWindow))]
        fn can_become_key_window(&self) -> bool {
            true
        }
    }
);

/// The class the floating window had before; there is only ever one popover.
static ORIGINAL: Mutex<Option<&'static AnyClass>> = Mutex::new(None);

/// Makes the window behind `ns_window` a panel that opens on every desktop, full-screen ones
/// included, without activating Kleari. Returns `false`, leaving the window unchanged, if it
/// can't be done safely.
///
/// # Safety
///
/// `ns_window` must be null or point to a live `NSWindow`.
pub unsafe fn float(ns_window: *mut std::ffi::c_void) -> bool {
    if MainThreadMarker::new().is_none() {
        return false;
    }
    // SAFETY: the caller passes null or a live NSWindow, and this is the main thread.
    let Some(window) = (unsafe { ns_window.cast::<NSWindow>().as_ref() }) else {
        return false;
    };
    let object: &AnyObject = window;
    let panel = PopoverPanel::class();
    if panel.instance_size() > object.class().instance_size() {
        return false;
    }
    // SAFETY: NSPanel is a subclass of NSWindow, so the object stays a valid NSWindow, and the
    // new class needs no more memory than the object has (checked above).
    let original = unsafe { AnyObject::set_class(object, panel) };
    *ORIGINAL.lock().unwrap_or_else(PoisonError::into_inner) = Some(original);

    window.setStyleMask(window.styleMask() | NSWindowStyleMask::NonactivatingPanel);
    window.setCollectionBehavior(
        window.collectionBehavior()
            | NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary,
    );
    window.setLevel(NSStatusWindowLevel);
    // Panels hide when their app is not the active one, which this one usually isn't.
    window.setHidesOnDeactivate(false);
    true
}

/// Gives a floating window its own class back, before it is destroyed. Does nothing to a
/// window that isn't floating.
///
/// # Safety
///
/// `ns_window` must be null or the live window `float` was applied to (or one never floated).
pub unsafe fn unfloat(ns_window: *mut std::ffi::c_void) {
    // SAFETY: the caller's promise is the same as `is_floating`'s.
    if MainThreadMarker::new().is_none() || !unsafe { is_floating(ns_window) } {
        return;
    }
    // SAFETY: not null and live, since it is floating; this is the main thread.
    let Some(window) = (unsafe { ns_window.cast::<NSWindow>().as_ref() }) else {
        return;
    };
    let Some(original) = ORIGINAL
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .take()
    else {
        return;
    };
    window.setStyleMask(window.styleMask() & !NSWindowStyleMask::NonactivatingPanel);
    // SAFETY: the class this same object had before `float` changed it.
    unsafe { AnyObject::set_class(window, original) };
}

/// Whether `float` has been applied to the window behind `ns_window`.
///
/// # Safety
///
/// `ns_window` must be null or point to a live `NSWindow`, on the main thread.
pub unsafe fn is_floating(ns_window: *mut std::ffi::c_void) -> bool {
    // SAFETY: the caller passes null or a live NSWindow, on the main thread.
    unsafe { ns_window.cast::<NSWindow>().as_ref() }.is_some_and(|window| {
        window
            .styleMask()
            .contains(NSWindowStyleMask::NonactivatingPanel)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_panel_class_fits_in_any_window() {
        assert!(PopoverPanel::class().instance_size() <= NSWindow::class().instance_size());
    }

    #[test]
    fn a_missing_window_is_left_alone() {
        // SAFETY: null is allowed.
        assert!(!unsafe { float(std::ptr::null_mut()) });
        // SAFETY: null is allowed.
        unsafe { unfloat(std::ptr::null_mut()) };
        // SAFETY: null is allowed.
        assert!(!unsafe { is_floating(std::ptr::null_mut()) });
    }
}
