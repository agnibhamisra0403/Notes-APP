import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, View, Dimensions, TouchableOpacity, Text, ActivityIndicator, ScrollView, Image } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { Canvas, Path, Skia, Line, Circle, vec, Group } from "@shopify/react-native-skia";
import { Gesture, GestureDetector, GestureHandlerRootView, PointerType } from "react-native-gesture-handler";
import { useSharedValue, runOnJS } from "react-native-reanimated";
import DraggableFlatList, { ScaleDecorator } from 'react-native-draggable-flatlist';

const COLORS = {
  primary: '#1E3765', accent: '#007FA3', background: '#E9ECEF',
  page: '#FFFFFF', textLight: '#FFFFFF', textDark: '#333333',
  templateLines: '#D0D6DC', sidebarBg: '#1C1C1E', sidebarBorder: '#333333',
  cardBackground: '#FFFFFF', overlay: 'rgba(0,0,0,0.8)'
};

const PEN_COLORS = ['#000000', '#FF3B30', '#007AFF', '#34C759', '#FF9500'];
const PEN_SIZES = [2, 4, 6];      
const ERASER_SIZES = [20, 40, 60]; 

const TOOLS = {
  PEN: { id: 'PEN', color: PEN_COLORS[0], strokeWidth: PEN_SIZES[1], blendMode: 'srcOver' },
  ERASER: { id: 'ERASER', color: 'transparent', strokeWidth: ERASER_SIZES[1], blendMode: 'clear' },
};

const STORAGE_KEY = '@notebook_library';
const { width: windowWidth } = Dimensions.get("window");
const pageWidth = (windowWidth - 250) * 0.85;
const pageHeight = pageWidth * (11 / 8.5);
const PAGE_MARGIN = 40; 
const THUMB_WIDTH = 90;
const THUMB_SCALE = THUMB_WIDTH / pageWidth;

export default function NotebookScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const scrollViewRef = useRef(null);

  const [notebook, setNotebook] = useState(null);
  const [activeTool, setActiveTool] = useState(TOOLS.PEN);
  const [pages, setPages] = useState([]);
  
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedPageIds, setSelectedPageIds] = useState(new Set());

  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [selectedImage, setSelectedImage] = useState(null);

  const activePath = useSharedValue(Skia.Path.Make());
  const startY = useSharedValue(0); 
  const [isAddingPage, setIsAddingPage] = useState(false);

  useEffect(() => {
    activePath.value = Skia.Path.Make();
  }, [activeTool, isSidebarOpen, isSelectionMode]);

  useEffect(() => {
    const loadNotebook = async () => {
      try {
        const data = await AsyncStorage.getItem(STORAGE_KEY);
        if (data) {
          const library = JSON.parse(data);
          const current = library.find(n => n.id === String(id));
          
          if (current) {
            setNotebook(current);
            if (!current.pages) {
              const oldStrokes = current.strokes || [];
              const migratedPages = Array.from({ length: current.pageCount || 1 }).map((_, i) => ({
                id: `page-${Date.now()}-${i}`,
                strokes: [], images: []
              }));
              oldStrokes.forEach(stroke => {
                try {
                  const path = Skia.Path.MakeFromSVGString(stroke.svg);
                  const bounds = path.computeTightBounds();
                  const pageIdx = Math.min(Math.floor(bounds.y / (pageHeight + PAGE_MARGIN)), migratedPages.length - 1);
                  path.offset(0, -(pageIdx * (pageHeight + PAGE_MARGIN)));
                  migratedPages[pageIdx].strokes.push({ ...stroke, svg: path.toSVGString() });
                } catch(e) {
                  migratedPages[0].strokes.push(stroke);
                }
              });
              setPages(migratedPages);
              saveToMemory(migratedPages);
            } else {
              const safePages = current.pages.map(p => ({ ...p, images: p.images || [] }));
              setPages(safePages);
            }
          }
        }
      } catch (error) {
        console.error("Error loading notebook:", error);
      }
    };
    loadNotebook();
  }, [id]);

  const saveToMemory = async (updatedPages) => {
    try {
      const data = await AsyncStorage.getItem(STORAGE_KEY);
      let library = JSON.parse(data) || [];
      const notebookIndex = library.findIndex(n => n.id === String(id));
      if (notebookIndex > -1) {
        library[notebookIndex].pages = updatedPages;
        delete library[notebookIndex].strokes; 
        delete library[notebookIndex].pageCount; 
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(library));
      }
    } catch (error) {
      console.error("Error saving:", error);
    }
  };

  const insertImage = async () => {
    let result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.8,
    });

    if (!result.canceled) {
      const newImage = {
        id: `img-${Date.now()}`,
        uri: result.assets[0].uri,
        x: 100, y: 100, 
        scale: 1, rotation: 0,
      };

      const updatedPages = [...pages];
      updatedPages[currentPageIndex].images.push(newImage);
      setPages(updatedPages);
      saveToMemory(updatedPages);
    }
  };

  const handleImageFingerTap = (pageIndex, image) => {
    activePath.value = Skia.Path.Make(); 
    setSelectedImage({ pageIndex, ...image }); 
  };

  const applyImageDelta = (dx, dy, ds) => {
    setSelectedImage(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        x: prev.x + dx,
        y: prev.y + dy,
        scale: Math.max(0.1, prev.scale + ds),
      };
    });
  };

  const rotateSelectedImage = () => {
    setSelectedImage(prev => {
      if (!prev) return prev;
      const updated = { ...prev, rotation: prev.rotation + 90 };
      commitImageState(updated);
      return updated;
    });
  };

  const commitImageState = (overrideState = null) => {
    const finalState = overrideState || selectedImage;
    if (!finalState) return;
    const updatedPages = [...pages];
    const imgIndex = updatedPages[finalState.pageIndex].images.findIndex(i => i.id === finalState.id);
    if (imgIndex > -1) {
      updatedPages[finalState.pageIndex].images[imgIndex] = { ...finalState };
      setPages(updatedPages);
      saveToMemory(updatedPages);
    }
  };

  const deleteSelectedImage = () => {
    if (!selectedImage) return;
    const updatedPages = [...pages];
    updatedPages[selectedImage.pageIndex].images = updatedPages[selectedImage.pageIndex].images.filter(img => img.id !== selectedImage.id);
    setPages(updatedPages);
    saveToMemory(updatedPages);
    setSelectedImage(null);
  };

  const handleStrokeEnd = (sy) => {
    const pageIndex = Math.min(Math.max(0, Math.floor(sy / (pageHeight + PAGE_MARGIN))), pages.length - 1);
    const pageOffsetY = pageIndex * (pageHeight + PAGE_MARGIN);
    const localPath = activePath.value.copy();
    localPath.offset(0, -pageOffsetY); 
    const svgString = localPath.toSVGString();
    
    const newStroke = { svg: svgString, tool: activeTool };
    const updatedPages = [...pages];
    updatedPages[pageIndex].strokes.push(newStroke);
    
    setPages(updatedPages);
    saveToMemory(updatedPages);
  };

  const pan = Gesture.Pan()
    .maxPointers(1)
    .onTouchesDown((e, manager) => {
      if (e.pointerType === PointerType.TOUCH) manager.fail();
    })
    .onStart((g) => {
      startY.value = g.y; 
      const newPath = Skia.Path.Make();
      newPath.moveTo(g.x, g.y);
      activePath.value = newPath;
    })
    .onUpdate((g) => {
      const newPath = activePath.value.copy();
      newPath.lineTo(g.x, g.y);
      activePath.value = newPath;
    })
    .onEnd(() => {
      runOnJS(handleStrokeEnd)(startY.value);
    })
    .minDistance(1);

  const handleScroll = (event) => {
    const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent;
    
    const visibleIndex = Math.round(contentOffset.y / (pageHeight + PAGE_MARGIN));
    if (visibleIndex !== currentPageIndex && visibleIndex >= 0 && visibleIndex < pages.length) {
      setCurrentPageIndex(visibleIndex);
    }

    if (layoutMeasurement.height + contentOffset.y >= contentSize.height + 50) {
      if (isAddingPage || !notebook) return;
      setIsAddingPage(true);
      const updatedPages = [...pages, { id: `page-${Date.now()}`, strokes: [], images: [] }];
      setPages(updatedPages);
      saveToMemory(updatedPages);
      setTimeout(() => setIsAddingPage(false), 1000);
    }
  };

  const deleteSelectedPages = () => {
    activePath.value = Skia.Path.Make();
    let updatedPages = pages.filter(p => !selectedPageIds.has(p.id));
    if (updatedPages.length === 0) {
      updatedPages = [{ id: `page-${Date.now()}`, strokes: [], images: [] }]; 
    }
    setPages(updatedPages);
    setSelectedPageIds(new Set());
    setIsSelectionMode(false);
    saveToMemory(updatedPages);
  };

  const scrollToPage = (index) => {
    scrollViewRef.current?.scrollTo({ y: index * (pageHeight + PAGE_MARGIN), animated: true });
  };

  const renderPageTemplate = (page) => {
    if (!notebook || page?.backgroundURI) return null;
    const spacing = 35;
    const lines = [];

    if (notebook.template === 'Ruled Wide' || notebook.template === 'Ruled Narrow') {
      const gap = notebook.template === 'Ruled Wide' ? 40 : 25;
      for (let y = gap; y < pageHeight; y += gap) {
        lines.push(<Line key={`h${y}`} p1={vec(0, y)} p2={vec(pageWidth, y)} color={COLORS.templateLines} strokeWidth={1} />);
      }
    } else if (notebook.template === 'Squared') {
      for (let y = spacing; y < pageHeight; y += spacing) {
        lines.push(<Line key={`h${y}`} p1={vec(0, y)} p2={vec(pageWidth, y)} color={COLORS.templateLines} strokeWidth={1} />);
      }
      for (let x = spacing; x < pageWidth; x += spacing) {
        lines.push(<Line key={`v${x}`} p1={vec(x, 0)} p2={vec(x, pageHeight)} color={COLORS.templateLines} strokeWidth={1} />);
      }
    } else if (notebook.template === 'Dotted') {
      for (let y = spacing; y < pageHeight; y += spacing) {
        for (let x = spacing; x < pageWidth; x += spacing) {
          lines.push(<Circle key={`d${x}-${y}`} c={vec(x, y)} r={1.5} color={COLORS.templateLines} />);
        }
      }
    }
    return lines;
  };

  if (!notebook) {
    return (
      <View style={[styles.container, { justifyContent: 'center' }]}>
        <ActivityIndicator size="large" color={COLORS.accent} />
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={styles.container}>

      {/* --- TOP TOOLBAR --- */}
      <View style={styles.toolbar}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
            <Text style={styles.toolText}>← Library</Text>
          </TouchableOpacity>
          <TouchableOpacity style={{ marginLeft: 20 }} onPress={() => setIsSidebarOpen(!isSidebarOpen)}>
            <Text style={{ color: COLORS.accent, fontSize: 16 }}>{isSidebarOpen ? 'Hide Pages' : 'Show Pages'}</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.titleText}>{notebook.title}</Text>

        <View style={styles.toolGroup}>
          <TouchableOpacity style={styles.toolButton} onPress={insertImage}>
            <Text style={styles.toolText}>+ Photo</Text>
          </TouchableOpacity>

          <View style={styles.colorPalette}>
            {activeTool.id === 'PEN' && (
              <>
                {PEN_COLORS.map(colorHex => (
                  <TouchableOpacity key={colorHex} style={[styles.colorSwatch, { backgroundColor: colorHex }, activeTool.color === colorHex && styles.activeColorSwatch]} onPress={() => setActiveTool({ ...activeTool, color: colorHex })} />
                ))}
                <View style={toolbarStyles.toolbarDivider} />
                {PEN_SIZES.map(size => (
                  <TouchableOpacity key={`pen-size-${size}`} style={[toolbarStyles.sizeSwatch, activeTool.strokeWidth === size && toolbarStyles.activeSizeSwatch]} onPress={() => setActiveTool({ ...activeTool, strokeWidth: size })}>
                    <View style={{ width: size * 2, height: size * 2, borderRadius: size, backgroundColor: COLORS.textLight }} />
                  </TouchableOpacity>
                ))}
                <View style={toolbarStyles.toolbarDivider} />
              </>
            )}

            {activeTool.id === 'ERASER' && (
              <>
                {ERASER_SIZES.map(size => (
                  <TouchableOpacity key={`eraser-size-${size}`} style={[toolbarStyles.sizeSwatch, activeTool.strokeWidth === size && toolbarStyles.activeSizeSwatch]} onPress={() => setActiveTool({ ...activeTool, strokeWidth: size })}>
                    <View style={{ width: size / 2, height: size / 2, borderRadius: size / 4, backgroundColor: 'transparent', borderWidth: 2, borderColor: COLORS.textLight }} />
                  </TouchableOpacity>
                ))}
                <View style={toolbarStyles.toolbarDivider} />
              </>
            )}
          </View>

          <TouchableOpacity style={[styles.toolButton, activeTool.id === 'PEN' && styles.activeButton]} onPress={() => setActiveTool({ ...TOOLS.PEN, color: activeTool.id === 'PEN' ? activeTool.color : TOOLS.PEN.color, strokeWidth: activeTool.id === 'PEN' ? activeTool.strokeWidth : PEN_SIZES[1] })}>
            <Text style={styles.toolText}>Pen</Text>
          </TouchableOpacity>

          <TouchableOpacity style={[styles.toolButton, activeTool.id === 'ERASER' && styles.activeButton]} onPress={() => setActiveTool({ ...TOOLS.ERASER, strokeWidth: activeTool.id === 'ERASER' ? activeTool.strokeWidth : ERASER_SIZES[1] })}>
            <Text style={styles.toolText}>Eraser</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* --- SPLIT SCREEN LAYOUT --- */}
      <View style={{ flex: 1, flexDirection: 'row' }}>
        
        {/* SIDEBAR */}
        {isSidebarOpen && (
          <View style={styles.sidebar}>
            <View style={styles.sidebarHeader}>
              {isSelectionMode ? (
                <>
                  <TouchableOpacity onPress={deleteSelectedPages}>
                    <Text style={{ color: '#FF3B30', fontWeight: 'bold' }}>Delete ({selectedPageIds.size})</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => { setIsSelectionMode(false); setSelectedPageIds(new Set()); }}>
                    <Text style={{ color: COLORS.accent }}>Cancel</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <TouchableOpacity onPress={() => setIsSelectionMode(true)}>
                  <Text style={{ color: COLORS.accent, fontWeight: 'bold' }}>Select</Text>
                </TouchableOpacity>
              )}
            </View>

            <DraggableFlatList
              data={pages}
              onDragEnd={({ data }) => {
                activePath.value = Skia.Path.Make();
                setPages(data);
                saveToMemory(data);
              }}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{ padding: 10, paddingBottom: 100 }}
              renderItem={({ item, drag, isActive, getIndex }) => {
                const index = getIndex();
                const isSelected = selectedPageIds.has(item.id);
                return (
                  <ScaleDecorator>
                    <TouchableOpacity
                      onLongPress={drag}
                      onPress={() => isSelectionMode ? togglePageSelection(item.id) : scrollToPage(index)}
                      disabled={isActive}
                      style={{ alignItems: 'center', marginVertical: 10 }}
                    >
                      <View style={[
                        styles.sidebarThumbnail,
                        isActive && { opacity: 0.5, borderColor: COLORS.accent, borderWidth: 2 },
                        isSelected && styles.selectedThumbnail
                      ]}>
                        {item.backgroundURI && (
                          <Image source={{ uri: item.backgroundURI }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                        )}

                        {item.images && item.images.length > 0 && (
                          <View style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} pointerEvents="none">
                            {item.images.map(img => (
                              <View key={`sidebar-img-${img.id}`} style={{
                                position: 'absolute',
                                left: img.x * THUMB_SCALE,
                                top: img.y * THUMB_SCALE,
                                transform: [{ scale: img.scale }, { rotate: `${img.rotation}deg` }]
                              }}>
                                <Image source={{ uri: img.uri }} style={{ width: 300 * THUMB_SCALE, height: 300 * THUMB_SCALE, resizeMode: 'contain' }} />
                              </View>
                            ))}
                          </View>
                        )}

                        <Canvas style={{ flex: 1 }} pointerEvents="none">
                          <Group transform={[{ scale: THUMB_SCALE }]}>
                            {renderPageTemplate(item)}
                            {item.strokes.map((stroke, sIdx) => (
                              <Path key={`thumb-stroke-${sIdx}`} path={stroke.svg} color={stroke.tool.color} style="stroke" strokeWidth={stroke.tool.strokeWidth} blendMode={stroke.tool.blendMode} />
                            ))}
                          </Group>
                        </Canvas>
                      </View>
                      <Text style={{ color: COLORS.textLight, marginTop: 8, fontWeight: 'bold' }}>{index + 1}</Text>
                    </TouchableOpacity>
                  </ScaleDecorator>
                );
              }}
            />
          </View>
        )}

        {/* DRAWING CANVAS AREA */}
        <View style={{ flex: 1 }}>
          <GestureDetector gesture={Gesture.Tap().onEnd(() => runOnJS(setSelectedImage)(null))}>
            <ScrollView
              ref={scrollViewRef}
              style={{ flex: 1, backgroundColor: COLORS.background }}
              contentContainerStyle={{ alignItems: 'center', paddingTop: 40, paddingBottom: 100 }}
              minimumZoomScale={1}
              maximumZoomScale={5}
              showsVerticalScrollIndicator={false}
              showsHorizontalScrollIndicator={false}
              bouncesZoom={true}
              onScroll={handleScroll}
              scrollEventThrottle={16}
              scrollEnabled={true} 
            >
              <GestureDetector gesture={pan}>
                <View style={{ width: pageWidth, height: pages.length * (pageHeight + PAGE_MARGIN) }}>
                  
                  {pages.map((page, index) => {
                    const offsetY = index * (pageHeight + PAGE_MARGIN);
                    return (
                      <View key={page.id} style={[styles.pageShadowWrapper, { top: offsetY, width: pageWidth, height: pageHeight }]}>
                        
                        <View style={[styles.pageClipWrapper, { width: pageWidth, height: pageHeight }]}>
                          
                          {page.backgroundURI && (
                            <Image source={{ uri: page.backgroundURI }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                          )}

                          <View style={[StyleSheet.absoluteFill, { zIndex: 5 }]} pointerEvents="box-none">
                            {page.images && page.images.map(img => {
                              const isSelected = selectedImage?.id === img.id;
                              const displayImg = isSelected ? selectedImage : img;
                              const currentScale = displayImg.scale || 1;

                              // --- THE FIX: INVERSE SCALING MATH ---
                              // We calculate an inverse size so that when the view is scaled up, 
                              // the border and handles visually shrink, staying mathematically identical to the user's eye!
                              const dynamicBorderWidth = isSelected ? (3 / currentScale) : 0;
                              const handleSize = 30 / currentScale;
                              const handleRadius = 15 / currentScale;
                              const handleOffset = -15 / currentScale;
                              const handleBorderWidth = 3 / currentScale;

                              const tapGesture = Gesture.Tap().onEnd(() => runOnJS(handleImageFingerTap)(index, displayImg));
                              
                              const dragGesture = Gesture.Pan()
                                .enabled(isSelected)
                                .onChange(g => runOnJS(applyImageDelta)(g.changeX, g.changeY, 0))
                                .onEnd(() => runOnJS(commitImageState)());

                              const scaleGesture = Gesture.Pan()
                                .onChange(g => runOnJS(applyImageDelta)(0, 0, g.changeX / 150))
                                .onEnd(() => runOnJS(commitImageState)());

                              return (
                                <GestureDetector key={img.id} gesture={isSelected ? Gesture.Simultaneous(tapGesture, dragGesture) : tapGesture}>
                                  <View 
                                    style={{ 
                                      position: 'absolute', 
                                      left: displayImg.x, top: displayImg.y, 
                                      transform: [{ scale: displayImg.scale }, { rotate: `${displayImg.rotation}deg` }],
                                      borderWidth: dynamicBorderWidth, borderColor: COLORS.accent 
                                    }}
                                  >
                                    <Image source={{ uri: displayImg.uri }} style={{ width: 300, height: 300, resizeMode: 'contain' }} />
                                    
                                    {isSelected && (
                                      <GestureDetector gesture={scaleGesture}>
                                        <View style={[editorStyles.scaleHandle, {
                                          width: handleSize, height: handleSize, borderRadius: handleRadius,
                                          borderWidth: handleBorderWidth, right: handleOffset, bottom: handleOffset
                                        }]} />
                                      </GestureDetector>
                                    )}
                                  </View>
                                </GestureDetector>
                              );
                            })}
                          </View>

                          <Canvas style={[StyleSheet.absoluteFill, { zIndex: 1 }]} pointerEvents="none">
                            {renderPageTemplate(page)}
                          </Canvas>

                          <Canvas style={[StyleSheet.absoluteFill, { zIndex: 10 }]} pointerEvents="none">
                            {page.strokes.map((stroke, sIdx) => (
                              <Path key={`stroke-${sIdx}`} path={stroke.svg} color={stroke.tool.color} style="stroke" strokeWidth={stroke.tool.strokeWidth} blendMode={stroke.tool.blendMode} />
                            ))}
                            <Group transform={[{ translateY: -offsetY }]}>
                              <Path path={activePath} color={activeTool.color} style="stroke" strokeWidth={activeTool.strokeWidth} blendMode={activeTool.blendMode} />
                            </Group>
                          </Canvas>

                        </View>
                      </View>
                    );
                  })}

                </View>
              </GestureDetector>
            </ScrollView>
          </GestureDetector>
        </View>

      </View>

      {/* --- CONTEXTUAL IMAGE TOOLBAR --- */}
      {selectedImage && (
        <View style={toolbarStyles.contextualToolbar}>
          
          <TouchableOpacity onPress={rotateSelectedImage}>
            <Text style={toolbarStyles.toolbarBtnText}>Rotate</Text>
          </TouchableOpacity>
          <View style={toolbarStyles.toolbarDivider} />

          <TouchableOpacity onPress={deleteSelectedImage}>
            <Text style={toolbarStyles.toolbarBtnTextTrash}>Delete Photo</Text>
          </TouchableOpacity>
          <View style={toolbarStyles.toolbarDivider} />
          
          <TouchableOpacity onPress={() => setSelectedImage(null)}>
            <Text style={toolbarStyles.toolbarBtnText}>Done</Text>
          </TouchableOpacity>
        </View>
      )}

    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  toolbar: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingTop: 50, paddingBottom: 15, paddingHorizontal: 20,
    backgroundColor: COLORS.primary, zIndex: 10, borderBottomWidth: 1, borderColor: '#0f1f3d'
  },
  backButton: { padding: 10 },
  titleText: { color: COLORS.textLight, fontSize: 18, fontWeight: 'bold' },
  toolGroup: { flexDirection: 'row', alignItems: 'center' },
  toolButton: {
    paddingVertical: 8, paddingHorizontal: 16, marginHorizontal: 5,
    borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.1)',
  },
  activeButton: { backgroundColor: COLORS.accent },
  toolText: { fontSize: 16, fontWeight: 'bold', color: COLORS.textLight },
  colorPalette: { flexDirection: 'row', alignItems: 'center', marginRight: 10 },
  colorSwatch: {
    width: 24, height: 24, borderRadius: 12, marginHorizontal: 6,
    borderWidth: 2, borderColor: 'transparent',
  },
  activeColorSwatch: { borderColor: COLORS.textLight, transform: [{ scale: 1.2 }] },
  sidebar: {
    width: 250,
    backgroundColor: COLORS.sidebarBg,
    borderRightWidth: 1,
    borderColor: COLORS.sidebarBorder,
  },
  sidebarHeader: {
    flexDirection: 'row', justifyContent: 'space-between', padding: 15,
    borderBottomWidth: 1, borderColor: COLORS.sidebarBorder,
  },
  sidebarThumbnail: {
    width: 90, height: 90 * (11/8.5), 
    backgroundColor: COLORS.cardBackground, 
    borderRadius: 6, 
    borderWidth: 3, borderColor: 'transparent',
    overflow: 'hidden'
  },
  selectedThumbnail: { borderColor: COLORS.accent },
  pageShadowWrapper: {
    position: 'absolute',
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15, shadowRadius: 10, elevation: 5,
  },
  pageClipWrapper: {
    backgroundColor: COLORS.page,
    overflow: 'hidden', 
  }
});

const toolbarStyles = StyleSheet.create({
  sizeSwatch: {
    width: 30, height: 30, borderRadius: 15, marginHorizontal: 4,
    justifyContent: 'center', alignItems: 'center',
    borderWidth: 1, borderColor: 'transparent',
  },
  activeSizeSwatch: { backgroundColor: 'rgba(255,255,255,0.2)', borderColor: 'rgba(255,255,255,0.4)' },
  toolbarDivider: { width: 1, height: 20, backgroundColor: '#444', marginHorizontal: 15 },
  contextualToolbar: {
    position: 'absolute', bottom: 40, alignSelf: 'center',
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.sidebarBg, paddingVertical: 12, paddingHorizontal: 20, borderRadius: 12,
    shadowColor: '#000', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.3, shadowRadius: 10, elevation: 10,
    zIndex: 100
  },
  toolbarBtnTextTrash: { color: '#FF3B30', fontSize: 16, marginHorizontal: 10, fontWeight: 'bold' },
  toolbarBtnText: { color: COLORS.accent, fontSize: 16, marginHorizontal: 10, fontWeight: 'bold' }
});

const editorStyles = StyleSheet.create({
  scaleHandle: {
    position: 'absolute',
    backgroundColor: COLORS.accent, borderColor: COLORS.page,
  }
});