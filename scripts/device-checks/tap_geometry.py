"""Find an exposed tap point in a book card partially behind floating tabs."""
def exposed_book_point(bounds, width, height, tab_top=None):
    left, top, right, bottom = bounds
    visible_top = max(top, int(height * .18))
    visible_bottom = min(bottom, tab_top - 12 if tab_top is not None else int(height * .9))
    left, right = max(0, left), min(width, right)
    if visible_bottom - visible_top < 24 or right <= left:
        return None
    return ((left + right) // 2, visible_top + min(40, (visible_bottom - visible_top) // 2))


def scroll_action(bounds, viewport, width, height, tab_top=None):
    """Use the actual scroll viewport, including visible controls below 85%."""
    left, top, right, bottom = viewport
    left, right = max(0, left), min(width, right)
    top, bottom = max(0, top), min(height, bottom, tab_top - 12 if tab_top is not None else height)
    if right-left < 24 or bottom-top < 80:
        raise ValueError('Scroll viewport is not exposed')
    x=(left+right)//2
    gesture=(x, int(top+(bottom-top)*.8), x, int(top+(bottom-top)*.25))
    point=None
    if len(bounds)==4:
        x1,y1,x2,y2=bounds
        x1,x2=max(left,x1),min(right,x2)
        y1,y2=max(top+8,y1),min(bottom-8,y2)
        if x2-x1>=24 and y2-y1>=24:point=((x1+x2)//2,(y1+y2)//2)
    return point,gesture
