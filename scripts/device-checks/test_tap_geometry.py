import unittest
from tap_geometry import exposed_book_point, scroll_action


class BookTapTests(unittest.TestCase):
    def test_partly_visible_card_uses_exposed_cover_above_tabs(self):
        point = exposed_book_point([28, 1800, 520, 2500], 1080, 2400, 2150)
        self.assertIsNotNone(point)
        self.assertTrue(1800 < point[1] < 2150)

    def test_fully_covered_card_requires_scroll(self):
        self.assertIsNone(exposed_book_point([28, 2180, 520, 2500], 1080, 2400, 2150))

    def test_card_clipped_by_header_uses_its_exposed_part(self):
        self.assertEqual(exposed_book_point([28, 0, 520, 900], 1080, 2400, 2150), (274, 472))


class ScrollActionTests(unittest.TestCase):
    def test_a_visible_sheet_option_below_85_percent_is_tappable(self):
        point,gesture=scroll_action([400,1640,700,1720],[0,280,1080,1750],1080,1920)
        self.assertIsNotNone(point)
        self.assertTrue(1640<point[1]<1720)
        self.assertTrue(280<gesture[3]<gesture[1]<1750)

    def test_gestures_stay_inside_a_short_sheet_above_its_footer(self):
        point,gesture=scroll_action([400,1400,700,1500],[0,500,1080,1200],1080,1920)
        self.assertIsNone(point)
        self.assertTrue(500<gesture[3]<gesture[1]<1200)

    def test_floating_navigation_still_covers_actions_beneath_it(self):
        point,gesture=scroll_action([400,1700,700,1800],[0,200,1080,1860],1080,1920,1650)
        self.assertIsNone(point)
        self.assertLess(gesture[1],1650)


if __name__ == '__main__':
    unittest.main()
