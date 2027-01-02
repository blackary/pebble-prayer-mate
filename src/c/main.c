#include <pebble.h>

static Window *window;
static TextLayer *status_layer, *title_layer, *body_layer, *footer_layer;
static ScrollLayer *scroll;
static char title[104] = "Prayer Path";
static char body[904] = "Open Prayer Path settings in the Pebble phone app to import your PrayerMate JSON export.\n\nUP / DOWN: scroll\nSELECT: next subject\nHold UP: previous subject\nHold SELECT: reconnect";
static char status[80] = "Welcome";
static char footer[48] = "Hold SELECT: connect";
static char token[80];
static bool waiting;
static int waiting_command;
static uint8_t page_flags;
enum { PAGE_MORE = 1, PAGE_EARLIER = 2 };
static AppTimer *timeout;
static int16_t content_height;

enum { CACHE_VALID = 1, CACHE_TITLE = 2, CACHE_STATUS = 3, CACHE_FOOTER = 4, CACHE_TOKEN = 5, CACHE_PAGE_FLAGS = 6, CACHE_BODY = 10 };

static void cache_write(void) {
  // The validity marker avoids displaying a partially saved page after a reset.
  persist_delete(CACHE_VALID);
  bool ok = persist_write_string(CACHE_TITLE, title) > 0;
  ok = (persist_write_string(CACHE_STATUS, status) > 0) && ok;
  ok = (persist_write_string(CACHE_FOOTER, footer) > 0) && ok;
  ok = (persist_write_string(CACHE_TOKEN, token) > 0) && ok;
  ok = (persist_write_int(CACHE_PAGE_FLAGS, page_flags) > 0) && ok;
  for (int i = 0; i < 4; i++) {
    int offset = i * 240;
    int length = sizeof(body) - offset;
    if (length > 240) length = 240;
    if (length > 0) ok = (persist_write_data(CACHE_BODY + i, body + offset, length) == length) && ok;
  }
  if (ok) persist_write_bool(CACHE_VALID, true);
}
static void cache_read(void) {
  if (!persist_read_bool(CACHE_VALID)) return;
  persist_read_string(CACHE_TITLE, title, sizeof(title));
  persist_read_string(CACHE_STATUS, status, sizeof(status));
  persist_read_string(CACHE_FOOTER, footer, sizeof(footer));
  persist_read_string(CACHE_TOKEN, token, sizeof(token));
  page_flags = persist_exists(CACHE_PAGE_FLAGS) ? persist_read_int(CACHE_PAGE_FLAGS) : 0;
  for (int i = 0; i < 4; i++) {
    int offset = i * 240;
    int length = sizeof(body) - offset;
    if (length > 240) length = 240;
    if (length > 0) persist_read_data(CACHE_BODY + i, body + offset, length);
  }
  body[sizeof(body) - 1] = '\0';
}
static void render(void) {
  if (!scroll) return;
  GRect bounds = layer_get_bounds(scroll_layer_get_layer(scroll));
  int inset = PBL_IF_ROUND_ELSE(15, 5);
  int width = bounds.size.w - inset * 2;
  text_layer_set_text(status_layer, status);
  text_layer_set_text(footer_layer, footer);
  text_layer_set_text(title_layer, title);
  text_layer_set_size(title_layer, GSize(width, 500));
  GSize title_size = text_layer_get_content_size(title_layer);
  int title_height = title_size.h + 9;
  layer_set_frame(text_layer_get_layer(title_layer), GRect(inset, 0, width, title_height));
  text_layer_set_text(body_layer, body);
  text_layer_set_size(body_layer, GSize(width, 6000));
  GSize body_size = text_layer_get_content_size(body_layer);
  layer_set_frame(text_layer_get_layer(body_layer), GRect(inset, title_height, width, body_size.h + 12));
  content_height = title_height + body_size.h + 18;
  scroll_layer_set_content_size(scroll, GSize(bounds.size.w, content_height));
  scroll_layer_set_content_offset(scroll, GPoint(0, 0), false);
}
static void connection_error(void *context) {
  timeout = NULL; waiting = false; waiting_command = 0;
  text_layer_set_text(footer_layer, "Phone needed. Hold SELECT");
}
static void request(int command) {
  if (waiting) return;
  if (!connection_service_peek_pebble_app_connection()) { connection_error(NULL); return; }
  DictionaryIterator *iter;
  if (app_message_outbox_begin(&iter) != APP_MSG_OK || !iter) { connection_error(NULL); return; }
  dict_write_int32(iter, MESSAGE_KEY_COMMAND, command);
  dict_write_cstring(iter, MESSAGE_KEY_TOKEN, token);
  if (app_message_outbox_send() != APP_MSG_OK) { connection_error(NULL); return; }
  waiting = true; waiting_command = command;
  text_layer_set_text(footer_layer, "Connecting...");
  timeout = app_timer_register(6000, connection_error, NULL);
}
static void scroll_by(int amount) {
  GPoint offset = scroll_layer_get_content_offset(scroll);
  GRect bounds = layer_get_bounds(scroll_layer_get_layer(scroll));
  int minimum = bounds.size.h - content_height;
  if (minimum > 0) minimum = 0;
  // Cross message-sized chunks only when the user scrolls past a boundary.
  if (amount < 0 && offset.y <= minimum && (page_flags & PAGE_MORE)) { request(3); return; }
  if (amount > 0 && offset.y >= 0 && (page_flags & PAGE_EARLIER)) { request(4); return; }
  int y = offset.y + amount;
  if (y < minimum) y = minimum;
  if (y > 0) y = 0;
  scroll_layer_set_content_offset(scroll, GPoint(0, y), true);
}
static void up(ClickRecognizerRef recognizer, void *context) { scroll_by(45); }
static void down(ClickRecognizerRef recognizer, void *context) { scroll_by(-45); }
static void next(ClickRecognizerRef recognizer, void *context) { request(1); }
static void previous(ClickRecognizerRef recognizer, void *context) { request(2); }
static void refresh(ClickRecognizerRef recognizer, void *context) { request(0); }
static void clicks(void *context) {
  window_single_click_subscribe(BUTTON_ID_UP, up);
  window_single_repeating_click_subscribe(BUTTON_ID_DOWN, 120, down);
  window_single_click_subscribe(BUTTON_ID_SELECT, next);
  window_long_click_subscribe(BUTTON_ID_UP, 650, previous, NULL);
  window_long_click_subscribe(BUTTON_ID_SELECT, 650, refresh, NULL);
}
static bool copy_tuple(DictionaryIterator *iter, uint32_t key, char *target, size_t size) {
  Tuple *tuple = dict_find(iter, key);
  if (!tuple || tuple->type != TUPLE_CSTRING || tuple->length < 1 || tuple->length > size || ((const char *)tuple->value)[tuple->length - 1] != '\0') return false;
  memcpy(target, tuple->value->cstring, tuple->length);
  return true;
}
static void inbox(DictionaryIterator *iter, void *context) {
  // Validate the complete frame before replacing the current page.
  const uint32_t keys[] = {MESSAGE_KEY_TITLE, MESSAGE_KEY_BODY, MESSAGE_KEY_STATUS, MESSAGE_KEY_FOOTER, MESSAGE_KEY_TOKEN};
  const size_t sizes[] = {sizeof(title), sizeof(body), sizeof(status), sizeof(footer), sizeof(token)};
  for (int i = 0; i < 5; i++) {
    Tuple *t = dict_find(iter, keys[i]);
    if (!t || t->type != TUPLE_CSTRING || t->length < 1 || t->length > sizes[i] || ((const char *)t->value)[t->length - 1] != '\0') return;
  }
  Tuple *flags = dict_find(iter, MESSAGE_KEY_PAGE_FLAGS);
  if (!flags || (flags->type != TUPLE_UINT && flags->type != TUPLE_INT) || (flags->length != 1 && flags->length != 2 && flags->length != 4)) return;
  // PebbleKit encodes numbers as integers; accept all supported integer sizes.
  uint32_t next_flags = flags->length == 1 ? flags->value->uint8 : flags->length == 2 ? flags->value->uint16 : flags->value->uint32;
  if (next_flags > 3) return;
  bool back_to_bottom = waiting_command == 4 && strcmp(token, dict_find(iter, MESSAGE_KEY_TOKEN)->value->cstring) != 0;
  page_flags = (uint8_t)next_flags;
  copy_tuple(iter, MESSAGE_KEY_TITLE, title, sizeof(title));
  copy_tuple(iter, MESSAGE_KEY_BODY, body, sizeof(body));
  copy_tuple(iter, MESSAGE_KEY_STATUS, status, sizeof(status));
  copy_tuple(iter, MESSAGE_KEY_FOOTER, footer, sizeof(footer));
  copy_tuple(iter, MESSAGE_KEY_TOKEN, token, sizeof(token));
  if (timeout) { app_timer_cancel(timeout); timeout = NULL; }
  waiting = false; waiting_command = 0; cache_write(); render();
  if (back_to_bottom) {
    GRect bounds = layer_get_bounds(scroll_layer_get_layer(scroll));
    int y = bounds.size.h - content_height;
    scroll_layer_set_content_offset(scroll, GPoint(0, y < 0 ? y : 0), false);
  }
}
static void outbox_failed(DictionaryIterator *iter, AppMessageResult reason, void *context) {
  if (timeout) { app_timer_cancel(timeout); timeout = NULL; }
  connection_error(NULL);
}
static TextLayer *make_text(GRect frame, const char *font, bool inverted) {
  TextLayer *layer = text_layer_create(frame);
  text_layer_set_font(layer, fonts_get_system_font(font));
  text_layer_set_background_color(layer, inverted ? GColorBlack : GColorWhite);
  text_layer_set_text_color(layer, inverted ? GColorWhite : GColorBlack);
  return layer;
}
static void load(Window *win) {
  Layer *root = window_get_root_layer(win);
  GRect b = layer_get_bounds(root);
  int top = PBL_IF_ROUND_ELSE(24, 2), bottom = PBL_IF_ROUND_ELSE(24, 2);
  status_layer = make_text(GRect(0, top, b.size.w, 20), FONT_KEY_GOTHIC_14, true);
  text_layer_set_text_alignment(status_layer, GTextAlignmentCenter);
  layer_add_child(root, text_layer_get_layer(status_layer));
  scroll = scroll_layer_create(GRect(0, top + 22, b.size.w, b.size.h - top - bottom - 44));
  scroll_layer_set_shadow_hidden(scroll, false);
  layer_add_child(root, scroll_layer_get_layer(scroll));
  title_layer = make_text(GRect(5, 0, b.size.w - 10, 50), FONT_KEY_GOTHIC_24_BOLD, false);
  body_layer = make_text(GRect(5, 50, b.size.w - 10, 100), FONT_KEY_GOTHIC_24, false);
  scroll_layer_add_child(scroll, text_layer_get_layer(title_layer));
  scroll_layer_add_child(scroll, text_layer_get_layer(body_layer));
  footer_layer = make_text(GRect(0, b.size.h - bottom - 20, b.size.w, 20), FONT_KEY_GOTHIC_14, true);
  text_layer_set_text_alignment(footer_layer, GTextAlignmentCenter);
  layer_add_child(root, text_layer_get_layer(footer_layer));
  render();
  if (persist_read_bool(CACHE_VALID)) text_layer_set_text(footer_layer, "Saved page. Connecting...");
}
static void unload(Window *win) {
  if (timeout) app_timer_cancel(timeout);
  text_layer_destroy(title_layer); text_layer_destroy(body_layer);
  text_layer_destroy(status_layer); text_layer_destroy(footer_layer);
  scroll_layer_destroy(scroll);
}
int main(void) {
  cache_read();
  window = window_create();
  window_set_background_color(window, GColorWhite);
  window_set_window_handlers(window, (WindowHandlers){.load = load, .unload = unload});
  window_set_click_config_provider(window, clicks);
  app_message_register_inbox_received(inbox);
  app_message_register_outbox_failed(outbox_failed);
  app_message_open(2048, 256);
  window_stack_push(window, true);
  app_event_loop();
  window_destroy(window);
}
